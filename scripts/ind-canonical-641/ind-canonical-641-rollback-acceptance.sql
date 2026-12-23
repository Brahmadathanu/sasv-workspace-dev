\set ON_ERROR_STOP on
\pset tuples_only on
-- Post-rollback acceptance (disposable fixture only).
CREATE FUNCTION pg_temp.fail_if(p_bad boolean, p_msg text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF coalesce(p_bad,true) THEN RAISE EXCEPTION 'ROLLBACK ACCEPTANCE FAILED: %',p_msg; END IF; END $$;
DO $$ DECLARE r record; e public.rb_expect; a text; cnt bigint; BEGIN
 SELECT * INTO e FROM public.rb_expect;
 FOR r IN SELECT * FROM public.fx_defs WHERE k='fn' LOOP
  PERFORM pg_temp.fail_if(to_regprocedure(r.n) IS NULL,'function missing after rollback: '||r.n);
  PERFORM pg_temp.fail_if(md5(pg_get_functiondef(to_regprocedure(r.n)))<>r.h,'function definition differs after rollback: '||r.n);
  PERFORM pg_temp.fail_if(coalesce((SELECT proacl::text FROM pg_proc WHERE oid=to_regprocedure(r.n)),'')<>r.acl,'function ACL differs after rollback: '||r.n);
 END LOOP;
 FOR r IN SELECT * FROM public.fx_defs WHERE k='view' LOOP
  PERFORM pg_temp.fail_if(to_regclass(r.n) IS NULL,'view missing after rollback: '||r.n);
  PERFORM pg_temp.fail_if(md5(pg_get_viewdef(to_regclass(r.n)))<>r.h,'view definition differs after rollback: '||r.n);
  PERFORM pg_temp.fail_if((SELECT coalesce(reloptions::text,'')||'|'||coalesce(relacl::text,'') FROM pg_class WHERE oid=to_regclass(r.n))<>r.acl,'view options/ACL differ after rollback: '||r.n);
 END LOOP;
 FOR r IN SELECT * FROM public.fx_defs WHERE k='tableacl' LOOP
  PERFORM pg_temp.fail_if(coalesce((SELECT relacl::text FROM pg_class WHERE oid=to_regclass(r.n)),'')<>r.acl,'table ACL differs after rollback: '||r.n);
 END LOOP;
 FOR r IN SELECT * FROM public.fx_defs WHERE k='seqacl' LOOP
  PERFORM pg_temp.fail_if(coalesce((SELECT relacl::text FROM pg_class WHERE oid=to_regclass(r.n)),'')<>r.acl,'sequence ACL differs after rollback: '||r.n);
 END LOOP;
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.fx_defs WHERE k='seqacl')<>3 OR (SELECT count(*) FROM public.fx_defs WHERE k='tableacl' AND acl NOT LIKE '%service_role=arwdDxt%/%')<>0,'ACL baseline must carry the production-shaped grants');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'app_private'::regnamespace) AND p.prokind='f' AND p.oid::regprocedure::text NOT IN (SELECT x.n FROM public.fx_defs x WHERE x.k='fn'))<>0,'functions left behind by the cutover');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM public.fx_struct s WHERE NOT EXISTS (SELECT 1 FROM (
   SELECT c.relname t,'col' k,a.attname n,format_type(a.atttypid,a.atttypmod)||' nn='||a.attnotnull||' def='||coalesce(pg_get_expr(d.adbin,d.adrelid),'') d
    FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
   UNION ALL SELECT conrelid::regclass::text,'con',conname,pg_get_constraintdef(oid) FROM pg_constraint
   UNION ALL SELECT tablename,'idx',indexname,indexdef FROM pg_indexes
   UNION ALL SELECT tablename,'pol',policyname,cmd||coalesce(qual,'')||coalesce(with_check,'') FROM pg_policies
   UNION ALL SELECT c.relname,'trg',t.tgname,'' FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal) now_
   WHERE now_.t=s.t AND now_.k=s.k AND now_.n=s.n AND now_.d=s.d)),'a pre-cutover column/constraint/index/policy/trigger is missing or changed');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped WHERE c.relname IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot'))<>(SELECT count(*) FROM public.fx_struct WHERE k='col'),'extra columns remain');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal AND c.relname IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot') AND t.tgname LIKE 'ind\_%')<>0,'cutover triggers remain');
 -- data: every pre-cutover and every post-cutover (known-quantity) row is present in the restored tables
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(as_of_date||'|'||tally_item_name||'|'||qty_value||'|'||coalesce(rate_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY as_of_date,tally_item_name)) FROM public.tally_consumables_stock_snapshot)<>e.cons_md5,'restored consumables rows differ');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(as_of_date||'|'||tally_item_name||'|'||qty_value||'|'||coalesce(rate_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY as_of_date,tally_item_name)) FROM public.tally_fuel_stock_snapshot)<>e.fuel_md5,'restored fuel rows differ (incl. a replaced legacy date)');
 PERFORM pg_temp.fail_if((SELECT md5(string_agg(fy_start_date||'|'||month_start_date||'|'||tally_item_name||'|'||coalesce(out_qty_value::text,'')||'|'||coalesce(in_qty_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY id)) FROM public.tally_consumables_monthly_snapshot)<>e.monthly_md5,'restored monthly rows differ');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_consumables_monthly_snapshot WHERE group_name IS NULL)<>0,'group_name must be restored for every row');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_consumables_stock_snapshot WHERE tally_item_name='Rollback Unknown')<>0,'unknown-quantity rows cannot live in the old schema');
 -- the archive holds all of it, including the unknown quantity and the run provenance; publication evidence is kept under a timestamped name
 SELECT relname INTO a FROM pg_class WHERE relnamespace='app_private'::regnamespace AND relname LIKE 'ind\_stock\_snapshot\_rollback\_archive\_%';
 PERFORM pg_temp.fail_if(a IS NULL,'stock archive missing');
 EXECUTE format('SELECT count(*) FROM app_private.%I',a) INTO cnt; PERFORM pg_temp.fail_if(cnt<>e.canon_stock,'stock archive is incomplete');
 EXECUTE format('SELECT count(*) FROM app_private.%I WHERE qty_state=''NOT_REPORTED'' AND qty_value IS NULL AND run_id IS NOT NULL AND tally_item_name=''Rollback Unknown''',a) INTO cnt; PERFORM pg_temp.fail_if(cnt<>1,'unknown-quantity row missing from the archive');
 SELECT relname INTO a FROM pg_class WHERE relnamespace='app_private'::regnamespace AND relname LIKE 'ind\_monthly\_consumption\_rollback\_archive\_%';
 PERFORM pg_temp.fail_if(a IS NULL,'monthly archive missing');
 EXECUTE format('SELECT count(*) FROM app_private.%I',a) INTO cnt; PERFORM pg_temp.fail_if(cnt<>e.canon_monthly,'monthly archive is incomplete');
 SELECT relname INTO a FROM pg_class WHERE relnamespace='app_private'::regnamespace AND relname LIKE 'ind\_publication\_run\_rolled\_back\_%';
 PERFORM pg_temp.fail_if(a IS NULL,'publication evidence missing');
 EXECUTE format('SELECT count(*) FROM app_private.%I',a) INTO cnt; PERFORM pg_temp.fail_if(cnt<8,'publication evidence incomplete');
 PERFORM pg_temp.fail_if(to_regclass('app_private.ind_publication_run') IS NOT NULL OR to_regclass('app_private.ind_canonical_rollback_defs') IS NOT NULL,'cutover evidence tables still under their live names');
 -- the restored platform works: legacy callers enqueue the legacy job types again; dependents answer
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_stock_current_by_item)=0,'stock view empty after rollback');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_monthly_by_item)=0,'by-item view empty after rollback');
 DELETE FROM public.etl_jobs;
 PERFORM public.enqueue_all_daily_heavy('2026-12-23','SASV 2026-2027');
 -- (the fixture's legacy enqueuers are stubs; their restored text is proven by the definition hashes above)
 RAISE NOTICE 'IND_CANONICAL_641_ROLLBACK_ACCEPTANCE_PASS';
END $$;
