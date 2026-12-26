-- Periodic Reporting (#641), P4: one material population, read from one published generation.  Requires P5 (20261228100000).
--
-- WHY.  The report kept a material only when two stored copies of its stock agreed, so short materials disappeared without a message; ranking favoured the wrong
-- materials; and one table row mixed three different questions.  See docs/executive-intelligence-r2/IND_641_MANAGEMENT_DESIGN_PLAN_20261225.md, sections 2, 6, 10.2.
--
-- WHAT.  periodic_private.material_shortage_population_v1() returns ONE row for every queue material of the published generation: SHORT, NOT_SHORT or NOT_ASSESSED
-- (with the reason).  Nothing is silently excluded.  One rank: distinct batches short, then batches already in process, then name, then item number; never quantity.
--   material_priority_v1 (every reader of the material section): the same materials, batch counts, rank and evidence state.  NO quantity, indent or value.
--     The released client's fields keep their names and types (compatibility fields), now calculated from the new population.
--   material_quantities.supply_position (MATERIAL_SUPPLY_POSITION_V1; the section already requires view right on the Procurement Execution Console): quantities,
--     outstanding approved indents, uncovered quantity, further indents for the month, outstanding indent value.
--   ind_priority_v1 (indirect materials, in the same section): a reader without that view right gets no indent quantity, net requirement, recommended quantity or
--     cover ratio; the items, their rank and recorded stock stay (plan acceptance 12 and 13).
-- Coverage is given only when the sets still carry the generation's stamp (otherwise UNAVAILABLE) and when the status copy agrees with the reservations for that
-- material (otherwise the material stays listed without a coverage class).  Newer stock or a new month since publication gives INTERIM.
--
-- SAFETY.  Exact pre-image md5 of the three replaced functions; pre-images captured into app_private.r3_rollback_defs (part 4).  section_v1, grants and the report
-- document are not changed.  Rollback: scripts/ind-canonical-641/p4-supply-641-rollback.sql.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';

DO $guard$
DECLARE r record; pins constant jsonb:='{
  "periodic_private.material_priority_v1(jsonb,jsonb,boolean)":"9464e4d332dc6ec47f7c24d80a5327c5",
  "periodic_private.material_quantities_v1()":"6c2518b17025aa8733a69dd5cf96a7cd",
  "periodic_private.ind_priority_v1(boolean)":"0d88e6a79aa6df166fff9dec206c4166",
  "public.ei_periodic_report_document_v1(text,date)":"b3f2d5759b848a9fd1c33d5cb99b67c6"}'::jsonb;
BEGIN
 IF to_regprocedure('app_private.material_set_stamps_v1(date)') IS NULL THEN RAISE EXCEPTION 'P4: P5 is not applied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM app_private.material_refresh_generation) THEN RAISE EXCEPTION 'P4: no published generation yet'; END IF;
 IF EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=4) THEN RAISE EXCEPTION 'P4 is already applied'; END IF;
 FOR r IN SELECT key sig, value #>> '{}' pin FROM jsonb_each(pins) LOOP
  IF md5(pg_get_functiondef(r.sig::regprocedure)) IS DISTINCT FROM r.pin THEN RAISE EXCEPTION 'P4: pre-image of % is not the pinned production definition',r.sig; END IF;
 END LOOP;
 INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5,acl)
  SELECT 4,key,pg_get_functiondef(key::regprocedure),value #>> '{}',(SELECT proacl::text FROM pg_proc WHERE oid=key::regprocedure) FROM jsonb_each(pins);
END $guard$;

-- The published generation and whether it can be used.  state: CURRENT | INTERIM | UNAVAILABLE.
CREATE FUNCTION periodic_private.material_generation_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
DECLARE g app_private.material_refresh_generation; d record; newer boolean; st text;
BEGIN
 SELECT * INTO g FROM app_private.material_refresh_generation ORDER BY generation_id DESC LIMIT 1;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','UNAVAILABLE','reason','NO_GENERATION'); END IF;
 d:=app_private.material_stock_digest_v1();
 newer:=d.digest IS DISTINCT FROM g.content_digest;
 st:=CASE WHEN app_private.material_set_stamps_v1(g.queue_month) IS DISTINCT FROM g.set_stamps THEN 'UNAVAILABLE'
          WHEN newer OR g.queue_month<>date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'INTERIM' ELSE 'CURRENT' END;
 RETURN jsonb_strip_nulls(jsonb_build_object('state',st,'reason',CASE WHEN st='UNAVAILABLE' THEN 'SETS_DO_NOT_MATCH_GENERATION' END,
   'generation',jsonb_build_object('id',g.generation_id,'assessed_at',g.published_at,'queue_month',g.queue_month,'rm_stock_as_of',g.rm_stock_as_of,
     'pm_stock_as_of',g.pm_stock_as_of,'newer_stock_loaded',newer)));
END $f$;

-- p_indents=false skips the outstanding-indent view (it recalculates every receipt allocation on each read).  Only coverage and uncovered quantity depend on it,
-- so callers that show neither (material_priority_v1) pass false; materials, states, ranks and batch counts are the same either way.
CREATE FUNCTION periodic_private.material_shortage_population_v1(p_indents boolean DEFAULT true)
RETURNS TABLE(kind text, stock_item_id bigint, name text, uom text, state text, reason text, impact_rank bigint, batches bigint, batches_short bigint,
  batches_in_process_short bigint, batches_own_need_exceeds_stock bigint, batches_competing bigint, requirement_lines bigint, short_qty numeric, stock_qty numeric,
  outstanding_indent_qty numeric, uncovered_qty numeric, coverage text, receiving_only boolean)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
 WITH g AS (SELECT queue_month m, generation_id FROM app_private.material_refresh_generation ORDER BY generation_id DESC LIMIT 1),
 res AS MATERIALIZED (
  SELECT 'RM'::text kind, r.rm_stock_item_id id, r.rm_name nm, r.rm_uom uom, r.product_id, r.batch_number, r.primary_state stage,
    r.required_from_stock_qty req, r.stock_qty_current stock, r.uncovered_qty unc
   FROM public.rm_reservation_snapshot_current_month r, g WHERE r.month_start=g.m AND r.rm_stock_item_id IS NOT NULL
  UNION ALL
  SELECT 'PM', r.pm_stock_item_id, r.pm_name, r.pm_uom, r.product_id, r.batch_number, r.primary_state, r.required_from_stock_qty, r.stock_qty_current, r.uncovered_qty
   FROM public.pm_reservation_snapshot_current_month r, g WHERE r.month_start=g.m AND r.pm_stock_item_id IS NOT NULL AND r.is_optional_pm IS NOT TRUE),
 -- the status copy of the same lines: a disagreement removes the coverage class, never the material
 stat AS MATERIALIZED (
  SELECT 'RM'::text kind, s.rm_stock_item_id id, s.product_id, s.batch_number, NULL::text stage, s.stock_qty stock, s.uncovered_qty unc, s.shortage_after_receiving_qty after_recv
   FROM public.rm_status_snapshot_current_month s, g WHERE s.month_start=g.m
  UNION ALL
  SELECT 'PM', s.pm_stock_item_id, s.product_id, s.batch_number, s.primary_state, s.stock_qty, s.uncovered_qty, NULL
   FROM public.pm_status_snapshot_current_month s, g WHERE s.month_start=g.m),
 cmp AS MATERIALIZED (
  SELECT r.kind, r.id, bool_or(s.id IS NOT NULL AND (s.stock IS DISTINCT FROM CASE WHEN r.stock>=0 THEN r.stock END AND s.stock IS DISTINCT FROM r.stock
          OR s.unc IS DISTINCT FROM r.unc)) disagree,
     sum(s.after_recv) after_recv, count(s.after_recv)=count(*) FILTER (WHERE r.kind='RM') recv_known
   FROM res r LEFT JOIN stat s ON s.kind=r.kind AND s.id=r.id AND s.product_id=r.product_id AND s.batch_number=r.batch_number AND (s.stage IS NULL OR s.stage=r.stage)
   GROUP BY r.kind, r.id),
 m AS MATERIALIZED (
  SELECT r.kind, r.id, min(r.nm COLLATE "C") nm, CASE WHEN count(DISTINCT lower(btrim(r.uom)))=1 THEN min(r.uom) END uom,
    count(DISTINCT lower(btrim(r.uom))) uoms,
    count(*) FILTER (WHERE r.unc IS NULL) unknown_lines, count(DISTINCT r.stock) stocks, min(r.stock) stock,
    count(DISTINCT (r.product_id,r.batch_number)) batches,
    count(DISTINCT (r.product_id,r.batch_number)) FILTER (WHERE r.unc>0) short_b,
    count(DISTINCT (r.product_id,r.batch_number)) FILTER (WHERE r.unc>0 AND r.stage<>'NOT_INITIATED') proc_b,
    count(DISTINCT (r.product_id,r.batch_number)) FILTER (WHERE r.unc>0 AND r.req>r.stock) own_b,
    count(*) FILTER (WHERE r.unc>0) short_lines, sum(r.unc) FILTER (WHERE r.unc>0) short_qty
   FROM res r GROUP BY r.kind, r.id),
 ind AS MATERIALIZED (
  SELECT b.stock_item_id id, sum(b.remaining_qty) qty, count(DISTINCT lower(btrim(b.uom_code))) uoms, min(lower(btrim(b.uom_code))) uom
   FROM public.v_proc_indent_line_balance b WHERE p_indents AND b.remaining_qty>0 AND b.stock_item_id IN (SELECT id FROM m) GROUP BY b.stock_item_id),
 -- why a material has no usable stock record, from the alias links and the latest loads
 latest AS MATERIALIZED (
  SELECT 'RM'::text kind, public.normalise_alias_key(t.tally_item_name) k, t.qty_value q FROM public.tally_rm_stock_snapshot t
   WHERE t.as_of_date=(SELECT max(as_of_date) FROM public.tally_rm_stock_snapshot)
  UNION ALL SELECT 'PM', public.normalise_alias_key(t.tally_item_name), t.qty_value FROM public.tally_plm_stock_snapshot t
   WHERE t.as_of_date=(SELECT max(as_of_date) FROM public.tally_plm_stock_snapshot)),
 why AS MATERIALIZED (
  SELECT m.kind, m.id, count(a.id) links, count(l.k) rows_found, sum(l.q) qty
   FROM m LEFT JOIN public.inv_stock_item_alias a ON a.inv_stock_item_id=m.id AND a.source_system='tally' AND a.status='mapped'
        AND a.source_kind=CASE m.kind WHEN 'RM' THEN 'rm' ELSE 'plm' END
     LEFT JOIN latest l ON l.kind=m.kind AND l.k=a.alias_key
   WHERE m.unknown_lines>0 GROUP BY m.kind, m.id),
 c AS (
  SELECT m.*, coalesce(i.qty,0) ind_qty,
    CASE WHEN m.unknown_lines>0 THEN 'NOT_ASSESSED' WHEN m.short_b>0 THEN 'SHORT' ELSE 'NOT_SHORT' END st,
    CASE WHEN m.unknown_lines>0 THEN
       CASE WHEN m.uoms>1 THEN 'UNIT_MISMATCH' WHEN w.links=0 THEN 'STOCK_ITEM_NOT_LINKED' WHEN w.rows_found=0 THEN 'STOCK_ITEM_NOT_IN_LOAD'
            WHEN w.qty<0 THEN 'NEGATIVE_STOCK'
            WHEN lower(btrim(m.uom)) IS DISTINCT FROM (SELECT lower(btrim(u.code)) FROM public.inv_stock_item s JOIN public.inv_uom u ON u.id=s.default_uom_id WHERE s.id=m.id) THEN 'UNIT_MISMATCH'
            ELSE 'NO_USABLE_STOCK' END
     WHEN m.short_b>0 AND (cmp.disagree OR m.stocks>1) THEN 'GENERATION_MISMATCH'
     WHEN m.short_b>0 AND i.id IS NOT NULL AND (i.uoms>1 OR i.uom IS DISTINCT FROM lower(btrim(m.uom))) THEN 'UNIT_MISMATCH' END why,
    cmp.after_recv, cmp.recv_known
  FROM m LEFT JOIN ind i ON i.id=m.id LEFT JOIN why w ON w.kind=m.kind AND w.id=m.id LEFT JOIN cmp ON cmp.kind=m.kind AND cmp.id=m.id)
 SELECT c.kind, c.id, c.nm, c.uom, c.st, c.why,
   CASE WHEN c.st='SHORT' THEN row_number() OVER (PARTITION BY c.st='SHORT' ORDER BY c.short_b DESC, c.proc_b DESC, c.nm, c.id) END,
   c.batches, CASE WHEN c.st='SHORT' THEN c.short_b ELSE 0 END, CASE WHEN c.st='SHORT' THEN c.proc_b ELSE 0 END,
   CASE WHEN c.st='SHORT' THEN c.own_b ELSE 0 END, CASE WHEN c.st='SHORT' THEN c.short_b-c.own_b ELSE 0 END,
   CASE WHEN c.st='SHORT' THEN c.short_lines ELSE 0 END,
   CASE WHEN c.st='SHORT' THEN c.short_qty END,
   CASE WHEN c.st<>'NOT_ASSESSED' THEN c.stock END,
   CASE WHEN c.st='SHORT' AND c.why IS NULL THEN c.ind_qty END,
   CASE WHEN c.st='SHORT' AND c.why IS NULL THEN greatest(c.short_qty-c.ind_qty,0) END,
   CASE WHEN c.st='SHORT' THEN CASE WHEN c.why IS NOT NULL THEN 'NOT_ASSESSED' WHEN c.ind_qty>=c.short_qty THEN 'FULL' WHEN c.ind_qty>0 THEN 'PART' ELSE 'NONE' END END,
   c.st='SHORT' AND c.kind='RM' AND c.recv_known AND c.after_recv=0
 FROM c
$f$;

-- Restricted breakdown.  Called only from material_quantities_v1, after its permission check.  p_plan is that function's planner output.
CREATE FUNCTION periodic_private.material_supply_position_v1(p_plan jsonb, p_month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
DECLARE head jsonb; c constant text:='MATERIAL_SUPPLY_POSITION_V1'; out jsonb;
BEGIN
 head:=periodic_private.material_generation_v1();
 IF head->>'state'='UNAVAILABLE' THEN RETURN head||jsonb_build_object('contract',c); END IF;
 WITH p AS MATERIALIZED (SELECT * FROM periodic_private.material_shortage_population_v1()),
 summ AS (
  SELECT k.kind, jsonb_build_object(
    'materials',count(p.stock_item_id),
    'short',count(*) FILTER (WHERE p.state='SHORT'),
    'full',count(*) FILTER (WHERE p.coverage='FULL'),
    'part',count(*) FILTER (WHERE p.coverage='PART'),
    'none',count(*) FILTER (WHERE p.coverage='NONE'),
    'coverage_not_assessed',count(*) FILTER (WHERE p.coverage='NOT_ASSESSED'),
    'shortage_not_assessed',count(*) FILTER (WHERE p.state='NOT_ASSESSED'),
    'receiving_only',count(*) FILTER (WHERE p.receiving_only)) j
  FROM (VALUES ('RM'),('PM')) k(kind) LEFT JOIN p ON p.kind=k.kind GROUP BY k.kind),
 plan AS (SELECT e->>'kind' kind,(e->>'id')::bigint id,e->'x' x FROM jsonb_array_elements(coalesce(p_plan,'[]'::jsonb)) e),
 further AS (
  SELECT pl.kind, pl.id, coalesce(s.name,'Item '||pl.id) name, pl.x->>'uom_code' uom, round((pl.x->>'net_after_indent')::numeric,3) qty,
    CASE pl.x->>'gate' WHEN 'AUTO_ELIGIBLE' THEN 'ESTABLISHED' WHEN 'MOQ_POLICY_REVIEW' THEN 'PROVISIONAL' END rs
  FROM plan pl LEFT JOIN public.inv_stock_item s ON s.id=pl.id),
 val AS (
  SELECT material_class_code kind, line_amount amt, approved_date FROM public.v_proc_indent_line_buylist_base WHERE qty_to_buy>0)
 SELECT jsonb_build_object(
   'summary',(SELECT jsonb_object_agg(kind,j) FROM summ),
   'items',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',kind,'stock_item_id',stock_item_id,'name',name,'uom',uom,'impact_rank',impact_rank,
       'batches_short',batches_short,'batches_in_process_short',batches_in_process_short,'batches_own_need_exceeds_stock',batches_own_need_exceeds_stock,
       'batches_competing',batches_competing,'short_qty',round(short_qty,3),'stock_qty',round(stock_qty,3),
       'outstanding_indent_qty',round(outstanding_indent_qty,3),'uncovered_qty',round(uncovered_qty,3),'coverage',coverage,'reason',reason,
       'receiving_only',receiving_only) ORDER BY impact_rank) FROM p WHERE state='SHORT'),'[]'),
   'not_assessed',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',kind,'stock_item_id',stock_item_id,'name',name,'batches',batches,'reason',reason)
       ORDER BY reason,name,stock_item_id) FROM p WHERE state='NOT_ASSESSED'),'[]'),
   'further_indent',CASE WHEN p_plan IS NULL THEN jsonb_build_object('state','UNAVAILABLE') ELSE jsonb_build_object(
       'planning_month',p_month,
       'counts',jsonb_build_object('RM',(SELECT count(*) FROM further WHERE kind='RM' AND rs IS NOT NULL AND qty>0),
                                   'PM',(SELECT count(*) FROM further WHERE kind='PM' AND rs IS NOT NULL AND qty>0)),
       'provisional',(SELECT count(*) FROM further WHERE rs='PROVISIONAL' AND qty>0),
       'not_assessed',(SELECT count(*) FROM further WHERE rs IS NULL),
       'items',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',kind,'stock_item_id',id,'name',name,'uom',uom,'qty',qty,'requirement_state',rs)
           ORDER BY kind DESC,name,id) FROM further WHERE rs IS NOT NULL AND qty>0),'[]')) END,
   'outstanding_indent_value',(SELECT jsonb_build_object(
       'known_value_inr',coalesce(round(sum(amt)),0),'lines',count(*),'lines_without_value',count(*) FILTER (WHERE amt IS NULL),
       'older_than_180_days_inr',coalesce(round(sum(amt) FILTER (WHERE approved_date<(now() AT TIME ZONE 'Asia/Kolkata')::date-180)),0),
       'published_at',(SELECT to_jsonb(r)->>'published_at' FROM public.proc_snapshot_refresh_control r WHERE r.refresh_name='procurement_execution_snapshots'),
       'by_kind',coalesce((SELECT jsonb_object_agg(kind,v) FROM (SELECT coalesce(kind,'OTHER') kind,round(sum(amt)) v FROM val GROUP BY 1) z),'{}')) FROM val))
 INTO out;
 RETURN head||jsonb_build_object('contract',c)||out;
END $f$;

REVOKE ALL ON FUNCTION periodic_private.material_generation_v1(), periodic_private.material_shortage_population_v1(boolean),
 periodic_private.material_supply_position_v1(jsonb,date) FROM PUBLIC;

-- Same name, arguments and released fields.  Materials, ranks and batch counts now come from the one population.  No quantity, indent or value leaves this function.
CREATE OR REPLACE FUNCTION periodic_private.material_priority_v1(p_rows jsonb, p_rm jsonb, p_complete boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 WITH head AS MATERIALIZED (SELECT periodic_private.material_generation_v1() h),
 p AS MATERIALIZED (SELECT x.* FROM head, LATERAL periodic_private.material_shortage_population_v1(false) x WHERE head.h->>'state'<>'UNAVAILABLE'),
 ranked AS MATERIALIZED (
  SELECT p.*, row_number() OVER (PARTITION BY p.kind ORDER BY p.impact_rank) rank FROM p WHERE p.state='SHORT'),
 lines AS MATERIALIZED (
  SELECT 'RM'::text kind, r.product_id, r.batch_number, r.primary_state, r.required_from_stock_qty>r.stock_qty_current own
   FROM public.rm_reservation_snapshot_current_month r, head WHERE head.h->>'state'<>'UNAVAILABLE'
     AND r.month_start=(head.h#>>'{generation,queue_month}')::date AND r.uncovered_qty>0
  UNION ALL
  SELECT 'PM', r.product_id, r.batch_number, r.primary_state, r.required_from_stock_qty>r.stock_qty_current
   FROM public.pm_reservation_snapshot_current_month r, head WHERE head.h->>'state'<>'UNAVAILABLE'
     AND r.month_start=(head.h#>>'{generation,queue_month}')::date AND r.uncovered_qty>0 AND r.is_optional_pm IS NOT TRUE),
 assessed AS MATERIALIZED (
  SELECT 'RM'::text kind, count(DISTINCT (r.product_id,r.batch_number)) n FROM public.rm_reservation_snapshot_current_month r, head
    WHERE head.h->>'state'<>'UNAVAILABLE' AND r.month_start=(head.h#>>'{generation,queue_month}')::date
  UNION ALL SELECT 'PM', count(DISTINCT (r.product_id,r.batch_number)) FROM public.pm_reservation_snapshot_current_month r, head
    WHERE head.h->>'state'<>'UNAVAILABLE' AND r.month_start=(head.h#>>'{generation,queue_month}')::date),
 kinds AS (
  SELECT k.kind,
   (SELECT n FROM assessed a WHERE a.kind=k.kind) assessed_batches,
   (SELECT count(DISTINCT (product_id,batch_number)) FROM lines l WHERE l.kind=k.kind) actionable_batches,
   (SELECT coalesce(sum(batches_short),0) FROM ranked r WHERE r.kind=k.kind) sum_of_item_batches,
   (SELECT jsonb_strip_nulls(jsonb_build_object(
       'RECORDED_STOCK_DEFICIT',nullif(count(DISTINCT (product_id,batch_number)) FILTER (WHERE own),0),
       'COMPETING_DEMAND',nullif(count(DISTINCT (product_id,batch_number)) FILTER (WHERE own IS NOT TRUE),0))) FROM lines l WHERE l.kind=k.kind) by_class,
   (SELECT coalesce(jsonb_object_agg(primary_state,n),'{}') FROM (SELECT primary_state,count(DISTINCT (product_id,batch_number)) n FROM lines l WHERE l.kind=k.kind GROUP BY 1) z) by_state,
   (SELECT coalesce(jsonb_agg(jsonb_build_object('material_id',r.stock_item_id,'material',r.name,'uom',r.uom,'rank',r.rank,'impact_rank',r.impact_rank,
        'affected_batches',r.batches_short,'deficit_batches',r.batches_own_need_exceeds_stock,'competing_demand_batches',r.batches_competing,
        'requirement_lines',r.requirement_lines,'batches_short',r.batches_short,'batches_in_process_short',r.batches_in_process_short) ORDER BY r.rank)
      FILTER (WHERE p_complete OR r.rank<=15),'[]') FROM ranked r WHERE r.kind=k.kind) items,
   (SELECT count(*) FROM ranked r WHERE r.kind=k.kind) ranked_items
  FROM (VALUES ('RM'),('PM')) k(kind)
 ), exc AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object('rm_stock_item_id',i->'rm_stock_item_id','name',i->'name','uom',i->'uom','batches',i->'batches',
     'record_class',CASE i->>'cause' WHEN 'STOCK_RECORD_EXCEPTION_NO_STOCK_ROW' THEN 'MISSING_STOCK_RECORD' WHEN 'STOCK_RECORD_EXCEPTION_DUPLICATE_ROWS' THEN 'DUPLICATE_STOCK_RECORD'
        WHEN 'STOCK_RECORD_EXCEPTION_NO_QUANTITY' THEN 'MISSING_STOCK_QUANTITY' WHEN 'STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY' THEN 'NEGATIVE_STOCK_RECORD'
        WHEN 'ISSUE_OR_UNIT_DISCREPANCY' THEN 'ISSUE_DISCREPANCY' WHEN 'RECORDED_QUANTITY_BELOW_REQUIREMENT' THEN 'RECORDED_STOCK_DEFICIT'
        WHEN 'COMPETING_DEMAND' THEN 'COMPETING_DEMAND' WHEN 'INTERNAL_SEMI_ROUTE' THEN 'INTERNAL_SEMI_ROUTE' ELSE 'EVIDENCE_REVIEW' END,
     'source_cause',i->'cause','physical_shortage_verified',false) ORDER BY (i->>'rank')::int),'[]') items
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_rm->'items')='array' THEN p_rm->'items' ELSE '[]'::jsonb END) i
 )
 SELECT jsonb_build_object('contract','MATERIAL_PRIORITY_V1',
  'basis','ONE_MATERIAL_POPULATION_FROM_THE_PUBLISHED_QUEUE_RESERVATIONS_NOT_PHYSICAL_SHORTAGE','physical_shortage_verified',false,
  'taxonomy',jsonb_build_array('RECORDED_STOCK_DEFICIT','COMPETING_DEMAND','NEGATIVE_STOCK_RECORD','MISSING_STOCK_RECORD','DUPLICATE_STOCK_RECORD',
     'MISSING_STOCK_QUANTITY','ISSUE_DISCREPANCY','INTERNAL_SEMI_ROUTE','RECEIVING_BACKED','ISSUE_PENDING_STOCK_AVAILABLE','EVIDENCE_REVIEW'),
  'ranking_rule','Items are ranked by distinct batches short, then by batches already in process that are short, then by name and item number. Quantities never affect the order.',
  'kinds',(SELECT jsonb_agg(jsonb_build_object('kind',kind,'assessed_batches',coalesce(assessed_batches,0),'actionable_batches',actionable_batches,
     'distinct_batches_by_class',by_class,'actionable_batches_by_queue_state',by_state,
     'ranked_items',ranked_items,'items_included',jsonb_array_length(items),'items',items,
     'overlap_note','A batch that needs several short materials is counted once in actionable_batches and once under each material; the item batch counts therefore do not add up to actionable_batches.',
     'sum_of_item_batches',sum_of_item_batches,'double_counting',false) ORDER BY kind DESC) FROM kinds),
  -- evidence state, counts and the unassessed materials with their cause, for every reader of this section
  'supply',(SELECT h||jsonb_build_object(
      'short',(SELECT jsonb_build_object('RM',count(*) FILTER (WHERE kind='RM'),'PM',count(*) FILTER (WHERE kind='PM')) FROM ranked),
      'not_assessed',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',kind,'stock_item_id',stock_item_id,'name',name,'batches',batches,'reason',reason)
          ORDER BY reason,name,stock_item_id) FROM p WHERE state='NOT_ASSESSED'),'[]')) FROM head),
  'rm_stock_record_exceptions',jsonb_build_object('basis','NOT_INITIATED_MANDATORY_STOCK_REQUIRED_RM_RECORDED_BOOK_STOCK','state',coalesce(p_rm->>'state','NOT_ESTABLISHED'),
     'physical_shortage_verified',false,'items',(SELECT items FROM exc)),
  'consistency',jsonb_build_object('annex_rows',(SELECT count(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_rows)='array' THEN p_rows ELSE '[]'::jsonb END)),
     'item_batches_le_actionable_times_items',(SELECT bool_and(sum_of_item_batches>=actionable_batches) FROM kinds),
     'summary_and_annex_source','PUBLISHED_GENERATION'),
  'unsupported_distinctions',jsonb_build_array(
     jsonb_build_object('distinction','IND_PRIORITY','state','NOT_ESTABLISHED','reason','Indirect materials (consumables and fuel) have stock records but no requirement basis, and the consumables stock source is stale; they are reported by the materials section and are not ranked here.')))
$function$;

-- The procurement section: unchanged, plus supply_position.  The planner is still read once per class.
CREATE OR REPLACE FUNCTION periodic_private.material_quantities_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
DECLARE
 mth date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
 c constant text:='MATERIAL_REQUIREMENT_QUANTITIES_V1';
 out jsonb;
 plan_rows jsonb;
BEGIN
 IF NOT coalesce(public.app_has_permission('module:procurement-execution-console','view'),false) THEN RAISE insufficient_privilege; END IF;
 BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind',z.kind,'id',(z.x->>'stock_item_id')::bigint,'x',z.x)),'[]'::jsonb) INTO plan_rows FROM (
    SELECT 'RM'::text kind,x FROM public.proc_pec_s5_unified_plan(mth,mth,1,'normal','plan',false) x
    UNION ALL SELECT 'PM',x FROM public.proc_pec_s5_unified_plan(mth,mth,2,'normal','plan',false) x) z;
  WITH pl AS MATERIALIZED (SELECT e->>'kind' kind,(e->>'id')::bigint id,e->'x' x FROM jsonb_array_elements(plan_rows) e),
  gr AS MATERIALIZED (
    SELECT CASE material_class_id WHEN 1 THEN 'RM' ELSE 'PM' END kind,stock_item_id id,sum(gross_required_qty) gross
    FROM public.v_mrp_procurement_plan WHERE month_start=mth AND material_class_id IN (1,2) GROUP BY 1,2),
  q AS MATERIALIZED (
    SELECT 'RM'::text kind,rm_stock_item_id id,count(DISTINCT rm_uom) nu,min(rm_uom) uom,sum(required_from_stock_qty) req,sum(uncovered_qty) unc
      FROM public.rm_reservation_snapshot_current_month WHERE month_start=mth AND rm_stock_item_id IS NOT NULL GROUP BY rm_stock_item_id
    UNION ALL
    SELECT 'PM',pm_stock_item_id,count(DISTINCT pm_uom),min(pm_uom),sum(required_from_stock_qty),sum(uncovered_qty)
      FROM public.pm_reservation_snapshot_current_month WHERE month_start=mth AND pm_stock_item_id IS NOT NULL GROUP BY pm_stock_item_id),
  u AS MATERIALIZED (
    SELECT kind,id FROM q
    UNION SELECT 'RM',rm_stock_item_id FROM public.rm_blockers_snapshot_current_month WHERE month_start=mth AND rm_stock_item_id IS NOT NULL
    UNION SELECT 'PM',pm_stock_item_id FROM public.pm_blockers_snapshot_current_month WHERE month_start=mth AND pm_stock_item_id IS NOT NULL),
  blk AS (
    SELECT u.kind,u.id,
     CASE WHEN pl.x IS NULL THEN 'NOT_IN_PROCUREMENT_PLAN'
          WHEN q.nu>1 OR (q.uom IS NOT NULL AND lower(q.uom) IS DISTINCT FROM lower(pl.x->>'uom_code')) THEN 'UNIT_MISMATCH'
          WHEN pl.x->>'gate'='AUTO_ELIGIBLE' THEN 'ESTABLISHED'
          WHEN pl.x->>'gate'='MOQ_POLICY_REVIEW' THEN 'PROVISIONAL'
          ELSE 'REVIEW_REQUIRED' END st,
     pl.x px,gr.gross,q.uom quom,q.req,q.unc
    FROM u LEFT JOIN pl ON pl.kind=u.kind AND pl.id=u.id LEFT JOIN gr ON gr.kind=u.kind AND gr.id=u.id LEFT JOIN q ON q.kind=u.kind AND q.id=u.id),
  fin AS (
    SELECT kind,id,st,
     CASE WHEN st IN ('NOT_IN_PROCUREMENT_PLAN','UNIT_MISMATCH') THEN jsonb_build_object('state',st)
     ELSE jsonb_strip_nulls(jsonb_build_object('state',st,'gate',px->>'gate','uom',px->>'uom_code',
       'gross_required_qty',round(gross,3),
       'stock_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'stock_qty')::numeric,3) END,
       'mrp_net_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'mrp_net_qty')::numeric,3) END,
       'outstanding_indent_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'outstanding_indent_qty')::numeric,3) END,
       'net_requirement_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'net_after_indent')::numeric,3) END,
       'moq_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'moq_qty')::numeric,3) END,
       'queue_basis',CASE WHEN quom IS NOT NULL THEN jsonb_build_object('required_from_stock_qty',round(req,3),'uncovered_qty',round(unc,3)) END)) END b
    FROM blk),
  perkind AS (
    SELECT kind,jsonb_object_agg(id::text,b) items,
      jsonb_build_object('materials',count(*),'established',count(*) FILTER (WHERE st='ESTABLISHED'),'provisional',count(*) FILTER (WHERE st='PROVISIONAL'),
        'review_required',count(*) FILTER (WHERE st='REVIEW_REQUIRED'),'not_in_procurement_plan',count(*) FILTER (WHERE st='NOT_IN_PROCUREMENT_PLAN'),
        'unit_mismatch',count(*) FILTER (WHERE st='UNIT_MISMATCH')) cnt,
      count(*) n,count(*) FILTER (WHERE st='ESTABLISHED') ok
    FROM fin GROUP BY kind)
  SELECT jsonb_build_object('contract',c,
     'state',CASE WHEN (SELECT coalesce(sum(n),0) FROM perkind)=0 THEN 'NO_QUEUE_MATERIALS' WHEN (SELECT sum(ok)=sum(n) FROM perkind) THEN 'ESTABLISHED' ELSE 'PARTIAL' END,
     'planning_month',mth,'stock_as_of',(SELECT max((x->>'stock_as_of')::date) FROM pl),'scope','NORMAL_PROCUREMENT_PLAN','method','plan','horizon_months',1,
     'source','proc_pec_s5_unified_plan',
     'computed_at',statement_timestamp(),
     'readiness_run_id',(SELECT run_id FROM app_private.material_readiness_control WHERE singleton),
     'readiness_calculated_at',(SELECT calculated_at FROM app_private.material_readiness_control WHERE singleton),
     'readiness_assessment_date',(SELECT assessment_date FROM app_private.material_readiness_control WHERE singleton),
     'basis','Required quantities come from the procurement planner for the planning month: gross requirement, then net requirement after recorded stock and outstanding indents, with purchase rounding. Queue basis is the queue allocation evidence and is a separate measure; it is not a procurement requirement.',
     'counts',coalesce((SELECT jsonb_object_agg(kind,cnt) FROM perkind),'{}'::jsonb),
     'items',coalesce((SELECT jsonb_object_agg(kind,items) FROM perkind),'{}'::jsonb))
  INTO out;
  RETURN out||jsonb_build_object('supply_position',periodic_private.material_supply_position_v1(plan_rows,mth));
 EXCEPTION WHEN insufficient_privilege THEN RAISE;
 WHEN OTHERS THEN
  RETURN jsonb_build_object('contract',c,'state','UNAVAILABLE','reason','PLANNER_NOT_READ','sqlstate',SQLSTATE,'planning_month',mth,'items','{}'::jsonb,
    'supply_position',periodic_private.material_supply_position_v1(NULL,mth));
 END;
END $f$;

-- Indirect materials: what a reader without procurement access may see of one ranked item.
CREATE FUNCTION periodic_private.ind_item_visible_v1(i jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
 SELECT CASE WHEN coalesce(public.app_has_permission('module:procurement-execution-console','view'),false) THEN i
  ELSE i||'{"outstanding_indent_qty":null,"net_requirement_qty":null,"recommended_qty":null,"cover_ratio":null,"procurement_restricted":true}'::jsonb END
$f$;
REVOKE ALL ON FUNCTION periodic_private.ind_item_visible_v1(jsonb) FROM PUBLIC;

DO $ind$
DECLARE d text:=pg_get_functiondef('periodic_private.ind_priority_v1(boolean)'::regprocedure); n text;
 a constant text:=$a$jsonb_agg(jsonb_build_object('rank',rank,$a$; b constant text:=$b$END) ORDER BY rank)$b$;
BEGIN
 IF (length(d)-length(replace(d,a,'')))<>length(a) OR (length(d)-length(replace(d,b,'')))<>length(b) THEN RAISE EXCEPTION 'P4: indirect item anchors not found exactly once'; END IF;
 n:=replace(replace(d,a,$x$jsonb_agg(periodic_private.ind_item_visible_v1(jsonb_build_object('rank',rank,$x$),b,$y$END)) ORDER BY rank)$y$);
 EXECUTE n;
END $ind$;

-- The report document runs many stored statements.  From the sixth report on one database connection PostgreSQL switched to saved general plans and the
-- monthly document took about 25 s instead of 16 s (observed 26 December 2026, with P4 absent).  This setting applies only while this function runs.
ALTER FUNCTION public.ei_periodic_report_document_v1(text,date) SET plan_cache_mode TO 'force_custom_plan';
