-- R4: guarded, resumable, per-run detail purge. Apply after R1, R2*, R3. PostgreSQL 17.
-- NOTHING here runs a purge. It installs: reviewed allowlist, catalog inventory, drift/dependency blockers, a resumable
-- one-table-per-call step function, scoped DELETE exception in the terminal-snapshot guard, and append-only receipts.
-- Supersedes S3K (run-87 archive workflow; superseded by owner decision — no archive prerequisite). S3K must never be applied
-- alongside this file (it aborts if costing_retention exists).
-- Hard rules enforced in code: no CASCADE, no TRUNCATE, no trigger disable, no header delete, never the active pricing authority or the
-- final approved run of a retained month, never a non-terminal run, designation rows themselves are never touched, fail closed on schema drift,
-- on unclassified run-linked relations, on permanent->purgeable FK edges, on unindexed edges without a recorded waiver.
BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE costing_retention.purge_allowlist (
 table_schema text NOT NULL, table_name text NOT NULL, run_column text NOT NULL,
 classification text NOT NULL CHECK (classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE','PERMANENT','SUMMARY_KEEP')),
 note text, reviewed_by text NOT NULL, reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 index_waiver_reason text,   -- explicit owner waiver when run/FK column is unindexed on a large relation
 PRIMARY KEY (table_schema,table_name)
);
CREATE TABLE costing_retention.retention_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 first_authoritative_month date NOT NULL CHECK (first_authoritative_month=date_trunc('month',first_authoritative_month)::date),
 window_previous_months integer NOT NULL CHECK (window_previous_months BETWEEN 0 AND 3),
 time_zone text NOT NULL DEFAULT 'Asia/Kolkata' CHECK (time_zone='Asia/Kolkata'),
 max_runs_per_tick integer NOT NULL DEFAULT 1 CHECK (max_runs_per_tick BETWEEN 1 AND 5),
 step_batch_rows integer NOT NULL DEFAULT 20000 CHECK (step_batch_rows BETWEEN 1 AND 200000),
 purge_enabled boolean NOT NULL DEFAULT false,
 pilot_run_id bigint REFERENCES costing.costing_refresh_run(id) ON DELETE RESTRICT,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO costing_retention.retention_policy(first_authoritative_month,window_previous_months) VALUES ('2026-11-01',3);
CREATE TABLE costing_retention.consumer_hold (
 refresh_run_id bigint NOT NULL REFERENCES costing.costing_refresh_run(id) ON DELETE RESTRICT,
 consumer text NOT NULL CHECK (btrim(consumer) <> ''),
 reason text NOT NULL CHECK (btrim(reason) <> ''),
 held_by text NOT NULL DEFAULT session_user,
 held_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (refresh_run_id,consumer)
);
CREATE TABLE costing_retention.retention_month_release (   -- explicit owner release of an unapproved month that would otherwise be a HOLD
 period_start date PRIMARY KEY CHECK (period_start=date_trunc('month',period_start)::date),
 reason text NOT NULL CHECK (length(btrim(reason))>=10), released_by text NOT NULL, released_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER retention_month_release_append_only BEFORE UPDATE OR DELETE ON costing_retention.retention_month_release FOR EACH ROW EXECUTE FUNCTION costing_retention.fn_reject_evidence_mutation();
CREATE TABLE costing_retention.purge_context (   -- transaction-scoped authority written ONLY by purge_run_step
 backend_pid integer NOT NULL, transaction_id xid8 NOT NULL, refresh_run_id bigint NOT NULL, table_name text NOT NULL,
 PRIMARY KEY (backend_pid,transaction_id)
);
CREATE TABLE costing_retention.purge_step_receipt (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, purge_receipt_id uuid NOT NULL,
 refresh_run_id bigint NOT NULL REFERENCES costing.costing_refresh_run(id) ON DELETE RESTRICT,
 table_name text NOT NULL, deleted_rows bigint NOT NULL CHECK (deleted_rows>=0), residual_after bigint,
 executed_by text NOT NULL DEFAULT session_user, transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
 executed_at timestamptz NOT NULL DEFAULT clock_timestamp(), kind text NOT NULL CHECK (kind IN ('STEP','FINAL'))
);
CREATE TRIGGER purge_step_receipt_append_only BEFORE UPDATE OR DELETE ON costing_retention.purge_step_receipt
 FOR EACH ROW EXECUTE FUNCTION costing_retention.fn_reject_evidence_mutation();
CREATE TRIGGER purge_step_receipt_no_truncate BEFORE TRUNCATE ON costing_retention.purge_step_receipt
 FOR EACH STATEMENT EXECUTE FUNCTION costing_retention.fn_reject_evidence_mutation();
REVOKE ALL ON ALL TABLES IN SCHEMA costing_retention FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA costing_retention FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE costing_retention.purge_allowlist ENABLE ROW LEVEL SECURITY;

-- Require every FK column among the leading key columns. Included, partial,
-- expression and unfinished indexes cannot establish this coverage.
CREATE FUNCTION costing_retention.fn_fk_index_covers(p_relation oid,p_columns smallint[])
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS (
   SELECT 1
   FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid
   JOIN pg_am am ON am.oid=idx.relam
   WHERE i.indrelid=p_relation AND i.indisvalid AND i.indisready AND i.indislive
     AND i.indpred IS NULL AND am.amname='btree' AND i.indnkeyatts>=cardinality(p_columns)
     AND ARRAY(SELECT k FROM unnest(i.indkey) WITH ORDINALITY x(k,n)
               WHERE n<=cardinality(p_columns) ORDER BY k)
       = ARRAY(SELECT k FROM unnest(p_columns) x(k) ORDER BY k)
 ) $$;

-- These production FKs retain their existing writer behaviour. The executor
-- proves its selected parent rows have zero matching children before any delete.
CREATE FUNCTION costing_retention.fn_is_pinned_cascade(p_constraint oid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS (
  SELECT 1 FROM pg_constraint k
  JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
  JOIN (VALUES
   ('product_qc_method_workload_snapshot','product_qc_method_workload_sn_product_workload_snapshot_id_fkey',
    'FOREIGN KEY (product_workload_snapshot_id) REFERENCES costing.product_qc_workload_snapshot(id) ON DELETE CASCADE'),
   ('sku_pricing_bridge_profit_snapshot','sku_pricing_bridge_profit_snaps_pricing_bridge_snapshot_id_fkey',
    'FOREIGN KEY (pricing_bridge_snapshot_id) REFERENCES costing.sku_pricing_bridge_snapshot(id) ON DELETE CASCADE'),
   ('sku_qc_allocation_snapshot','sku_qc_allocation_snapshot_product_qc_allocation_snapshot__fkey',
    'FOREIGN KEY (product_qc_allocation_snapshot_id) REFERENCES costing.product_qc_allocation_snapshot(id) ON DELETE CASCADE')
  ) pin(child_name,constraint_name,definition) ON c.relname=pin.child_name AND k.conname=pin.constraint_name
  WHERE k.oid=p_constraint AND n.nspname='costing' AND k.contype='f' AND k.confdeltype='c'
    AND k.convalidated AND k.conparentid=0 AND pg_get_constraintdef(k.oid)=pin.definition
 ) $$;

INSERT INTO costing_retention.purge_allowlist(table_schema,table_name,run_column,classification,note,reviewed_by) VALUES
 ('costing_retention','retention_policy','pilot_run_id','PERMANENT','Owner-controlled pilot selection','R4 engine migration'),
 ('costing_retention','consumer_hold','refresh_run_id','PERMANENT','Unresolved consumer holds','R4 engine migration');

-- Catalog inventory of every relation directly linked to a run header by a single-column FK (+ multi-column = drift).
CREATE FUNCTION costing_retention.fn_run_linked_inventory()
RETURNS TABLE(table_schema text,table_name text,run_column text,fk_name text,fk_columns int,classification text,
              run_column_indexed boolean,allocated_bytes bigint,has_business_triggers boolean,keyless boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,costing_retention AS $$
 SELECT n.nspname::text,c.relname::text,coalesce(a.attname::text,'<multi>'),con.conname::text,array_length(con.conkey,1),
   coalesce(al.classification,'UNCLASSIFIED'),
   costing_retention.fn_fk_index_covers(c.oid,con.conkey),
   pg_total_relation_size(c.oid),
   EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal AND t.tgenabled<>'D'),
   NOT EXISTS(SELECT 1 FROM pg_constraint pk WHERE pk.contype='p' AND pk.conrelid=c.oid)
 FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 LEFT JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=con.conkey[1] AND array_length(con.conkey,1)=1
 LEFT JOIN costing_retention.purge_allowlist al ON al.table_schema=n.nspname AND al.table_name=c.relname
 WHERE con.contype='f' AND con.confrelid='costing.costing_refresh_run'::regclass $$;

-- Drift / dependency findings that are independent of any particular run (empty set = structurally safe).
CREATE FUNCTION costing_retention.fn_purge_structural_blockers()
RETURNS TABLE(blocker text,detail text)
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,costing_retention AS $$
BEGIN
 RETURN QUERY SELECT 'UNCLASSIFIED_RUN_LINKED_RELATION',i.table_schema||'.'||i.table_name FROM costing_retention.fn_run_linked_inventory() i WHERE i.classification='UNCLASSIFIED';
 RETURN QUERY SELECT 'MULTI_COLUMN_RUN_FK',i.table_schema||'.'||i.table_name FROM costing_retention.fn_run_linked_inventory() i WHERE i.fk_columns<>1;
 RETURN QUERY SELECT 'ALLOWLIST_RUN_COLUMN_MISMATCH',al.table_schema||'.'||al.table_name FROM costing_retention.purge_allowlist al
   JOIN costing_retention.fn_run_linked_inventory() i ON i.table_schema=al.table_schema AND i.table_name=al.table_name AND i.run_column IS DISTINCT FROM al.run_column;
 RETURN QUERY SELECT 'ALLOWLIST_RELATION_MISSING',al.table_schema||'.'||al.table_name FROM costing_retention.purge_allowlist al
   WHERE al.classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE') AND NOT EXISTS (SELECT 1 FROM costing_retention.fn_run_linked_inventory() i WHERE i.table_schema=al.table_schema AND i.table_name=al.table_name);
 -- every FK that references a purgeable relation must come from another purgeable relation of the same closure
 RETURN QUERY SELECT 'NON_PURGEABLE_REFERENCES_PURGEABLE',cn.nspname||'.'||cc.relname||' -> '||pn.nspname||'.'||pc.relname
   FROM pg_constraint k JOIN pg_class cc ON cc.oid=k.conrelid JOIN pg_namespace cn ON cn.oid=cc.relnamespace
   JOIN pg_class pc ON pc.oid=k.confrelid JOIN pg_namespace pn ON pn.oid=pc.relnamespace
   JOIN costing_retention.purge_allowlist pal ON pal.table_schema=pn.nspname AND pal.table_name=pc.relname AND pal.classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE')
   LEFT JOIN costing_retention.purge_allowlist cal ON cal.table_schema=cn.nspname AND cal.table_name=cc.relname
   WHERE k.contype='f' AND (cal.table_name IS NULL OR cal.classification NOT IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE'));
 RETURN QUERY SELECT 'SELF_REFERENCING_PURGEABLE_FK',cn.nspname||'.'||cc.relname FROM pg_constraint k JOIN pg_class cc ON cc.oid=k.conrelid
   JOIN pg_namespace cn ON cn.oid=cc.relnamespace JOIN costing_retention.purge_allowlist pal ON pal.table_schema=cn.nspname AND pal.table_name=cc.relname
   AND pal.classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE') WHERE k.contype='f' AND k.conrelid=k.confrelid;
 -- Existing production CASCADE edges are only safe with the per-batch zero-child proof.
 RETURN QUERY SELECT 'CASCADING_FK_ON_PURGEABLE',cn.nspname||'.'||cc.relname||'.'||k.conname FROM pg_constraint k JOIN pg_class cc ON cc.oid=k.conrelid
   JOIN pg_namespace cn ON cn.oid=cc.relnamespace JOIN pg_class pc ON pc.oid=k.confrelid JOIN pg_namespace pn ON pn.oid=pc.relnamespace
   JOIN costing_retention.purge_allowlist pal ON pal.table_schema=pn.nspname AND pal.table_name=pc.relname AND pal.classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE')
   WHERE k.contype='f' AND k.confdeltype IN ('c','n','d')
     AND NOT costing_retention.fn_is_pinned_cascade(k.oid);
 -- unindexed run column or unindexed child FK edge without an explicit waiver
 RETURN QUERY SELECT 'UNINDEXED_RUN_COLUMN_NO_WAIVER',i.table_schema||'.'||i.table_name FROM costing_retention.fn_run_linked_inventory() i
   JOIN costing_retention.purge_allowlist al ON al.table_schema=i.table_schema AND al.table_name=i.table_name
   WHERE al.classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE') AND NOT i.run_column_indexed AND al.index_waiver_reason IS NULL AND i.allocated_bytes>8*1024*1024;
 RETURN QUERY SELECT 'UNINDEXED_CHILD_FK_NO_WAIVER',cn.nspname||'.'||cc.relname||'.'||k.conname FROM pg_constraint k JOIN pg_class cc ON cc.oid=k.conrelid
   JOIN pg_namespace cn ON cn.oid=cc.relnamespace JOIN pg_class pc ON pc.oid=k.confrelid JOIN pg_namespace pn ON pn.oid=pc.relnamespace
   JOIN costing_retention.purge_allowlist pal ON pal.table_schema=pn.nspname AND pal.table_name=pc.relname AND pal.classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE')
   JOIN costing_retention.purge_allowlist cal ON cal.table_schema=cn.nspname AND cal.table_name=cc.relname
   WHERE k.contype='f' AND k.confrelid<>'costing.costing_refresh_run'::regclass
     AND NOT costing_retention.fn_fk_index_covers(cc.oid,k.conkey)
     AND cal.index_waiver_reason IS NULL AND pg_total_relation_size(cc.oid)>8*1024*1024;
 -- legacy acceptance->snapshot FKs (R2C) must be gone
 RETURN QUERY SELECT 'R2C_NOT_APPLIED',cn.nspname||'.'||cc.relname||'.'||k.conname FROM pg_constraint k JOIN pg_class cc ON cc.oid=k.conrelid
   JOIN pg_namespace cn ON cn.oid=cc.relnamespace JOIN pg_class pc ON pc.oid=k.confrelid JOIN pg_namespace pn ON pn.oid=pc.relnamespace
   JOIN costing_retention.purge_allowlist pal ON pal.table_schema=pn.nspname AND pal.table_name=pc.relname AND pal.classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE')
   WHERE k.contype='f' AND cc.relname IN ('regional_marketing_evidence_acceptance','sales_allocation_quantity_driver_acceptance');
END $$;

-- Child-first order over purgeable relations (Kahn, in memory; no temp tables so it is callable repeatedly in one txn). Raises on cycle.
CREATE FUNCTION costing_retention.fn_purge_order()
RETURNS TABLE(ord int,table_schema text,table_name text,run_column text)
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,costing_retention AS $$
DECLARE remaining text[]; pick text[]; k text; n int:=0;
BEGIN
 SELECT array_agg(al.table_schema||'.'||al.table_name) INTO remaining FROM costing_retention.purge_allowlist al
  WHERE al.classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE');
 IF remaining IS NULL THEN RETURN; END IF;
 WHILE cardinality(remaining)>0 LOOP
  -- a relation is deletable now if no still-remaining purgeable relation references it
  pick:=ARRAY(SELECT r FROM unnest(remaining) r WHERE NOT EXISTS (
     SELECT 1 FROM pg_constraint c JOIN pg_class cc ON cc.oid=c.conrelid JOIN pg_namespace cn ON cn.oid=cc.relnamespace
     JOIN pg_class pc ON pc.oid=c.confrelid JOIN pg_namespace pn ON pn.oid=pc.relnamespace
     WHERE c.contype='f' AND c.conrelid<>c.confrelid AND pn.nspname||'.'||pc.relname=r AND (cn.nspname||'.'||cc.relname)=ANY(remaining)) ORDER BY r);
  IF cardinality(pick)=0 THEN RAISE EXCEPTION 'PURGE_ORDER_CYCLE among purgeable relations'; END IF;
  FOREACH k IN ARRAY pick LOOP
   n:=n+1;
   RETURN QUERY SELECT n,al.table_schema,al.table_name,al.run_column FROM costing_retention.purge_allowlist al WHERE al.table_schema||'.'||al.table_name=k;
  END LOOP;
  remaining:=ARRAY(SELECT r FROM unnest(remaining) r WHERE NOT r=ANY(pick));
 END LOOP;
END $$;

-- Authority check used by the terminal-snapshot guard (DELETE only, exact run + table, same backend + transaction).
CREATE FUNCTION costing_retention.is_authorized_purge_delete(p_run bigint,p_table text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,costing_retention AS $$
 SELECT EXISTS(SELECT 1 FROM costing_retention.purge_context x WHERE x.backend_pid=pg_backend_pid()
   AND x.transaction_id=pg_current_xact_id() AND x.refresh_run_id=p_run AND x.table_name=p_table) $$;
REVOKE ALL ON FUNCTION costing_retention.is_authorized_purge_delete(bigint,text) FROM PUBLIC,anon,authenticated,service_role;

-- Retention clock (Asia/Kolkata calendar). A private fixed-date table may exist ONLY in isolated test databases.
CREATE FUNCTION costing_retention.fn_today_ist() RETURNS date LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE d date;
BEGIN
 IF to_regclass('costing_retention.test_clock') IS NOT NULL THEN EXECUTE 'SELECT fixed_today FROM costing_retention.test_clock' INTO d; END IF;
 RETURN coalesce(d,(now() AT TIME ZONE 'Asia/Kolkata')::date);
END $$;
-- First day of the retention window: never earlier than the first authoritative month, never more than N previous months.
CREATE FUNCTION costing_retention.fn_window_start(p_today date DEFAULT NULL) RETURNS date
LANGUAGE sql STABLE SET search_path=pg_catalog,costing_retention AS $$
 SELECT greatest(p.first_authoritative_month,(date_trunc('month',coalesce(p_today,costing_retention.fn_today_ist()))-make_interval(months=>p.window_previous_months))::date)
 FROM costing_retention.retention_policy p $$;
-- Run is the active pricing authority: the APPROVED pointer run of the latest approved period, or an approved pointer run of a
-- pre-authoritative month while no approved run exists yet in an authoritative month (cutover pending).
CREATE FUNCTION costing_retention.fn_is_active_pricing_authority(p_run bigint) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,costing,costing_retention AS $$
DECLARE v_period date; v_appr bigint; v_max date; v_first date;
BEGIN
 SELECT r.period_start INTO v_period FROM costing.costing_refresh_run r WHERE r.id=p_run;
 IF v_period IS NULL THEN RETURN false; END IF;
 -- cheap lookups on the governed pointer (selection_basis='APPROVED' is the approved run of a month)
 SELECT x.refresh_run_id INTO v_appr FROM costing.v_current_successful_costing_refresh_run x WHERE x.period_start=v_period AND x.selection_basis='APPROVED';
 IF v_appr IS DISTINCT FROM p_run THEN RETURN false; END IF;
 SELECT max(x.period_start) INTO v_max FROM costing.v_current_successful_costing_refresh_run x WHERE x.selection_basis='APPROVED';
 IF v_period=v_max THEN RETURN true; END IF;
 SELECT p.first_authoritative_month INTO v_first FROM costing_retention.retention_policy p;
 RETURN v_period<v_first AND NOT EXISTS (SELECT 1 FROM costing.v_current_successful_costing_refresh_run y WHERE y.selection_basis='APPROVED' AND y.period_start>=v_first);
END $$;
REVOKE ALL ON FUNCTION costing_retention.fn_window_start(date),costing_retention.fn_is_active_pricing_authority(bigint) FROM PUBLIC,anon,authenticated,service_role;

-- Per-run blockers (empty = this run may be purged now).
CREATE FUNCTION costing_retention.fn_purge_run_specific_blockers(p_run bigint)
RETURNS TABLE(blocker text,detail text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,costing,costing_retention AS $$
DECLARE l costing.costing_run_retention_ledger; r costing.costing_refresh_run; v_disp bigint; v_appr bigint; k record; x boolean; v_first date; v_ws date;
BEGIN
 SELECT * INTO l FROM costing.costing_run_retention_ledger WHERE refresh_run_id=p_run;
 SELECT * INTO r FROM costing.costing_refresh_run WHERE id=p_run;
 IF l.refresh_run_id IS NULL OR r.id IS NULL THEN RETURN QUERY SELECT 'RUN_NOT_FOUND',p_run::text; RETURN; END IF;
 RETURN QUERY SELECT 'UNRESOLVED_CONSUMER',h.consumer||': '||h.reason
   FROM costing_retention.consumer_hold h WHERE h.refresh_run_id=p_run;
 -- The append-only AU-9 provenance is outside the FK inventory. A populated
 -- run holds until that evidence has a governed retention disposition.
 IF to_regclass('costing.route_step_load_provenance_snapshot') IS NOT NULL THEN
  EXECUTE 'SELECT EXISTS(SELECT 1 FROM costing.route_step_load_provenance_snapshot WHERE refresh_run_id=$1)' INTO x USING p_run;
  IF x THEN RETURN QUERY SELECT 'IMMUTABLE_ROUTE_PROVENANCE','AU-9 provenance requires a governed disposition'; END IF;
 END IF;
 IF l.detail_state='DETAILS_PURGED' THEN RETURN QUERY SELECT 'ALREADY_PURGED',p_run::text; END IF;
 IF r.overall_status IN ('QUEUED','RUNNING') THEN RETURN QUERY SELECT 'RUN_NOT_TERMINAL',r.overall_status; END IF;
 -- Pointer-derived verdicts (pricing authority, retained final, designated-without-final, displayed-in-window) are evaluated only
 -- BEFORE a purge starts. Once PURGE_IN_PROGRESS the run is already unavailable (R3) and no longer the approved/displayed pointer, so
 -- re-deriving them would flip the verdict mid-purge and strand the run. Hard blockers below still apply to in-flight runs.
 IF l.detail_state<>'PURGE_IN_PROGRESS' THEN
 SELECT s.displayed_run_id,s.approved_run_id INTO v_disp,v_appr FROM costing.v_costing_period_run_status s WHERE s.period_start=r.period_start;
 SELECT p.first_authoritative_month INTO v_first FROM costing_retention.retention_policy p;
 v_ws:=costing_retention.fn_window_start();
 IF costing_retention.fn_is_active_pricing_authority(p_run)
  THEN RETURN QUERY SELECT 'ACTIVE_PRICING_AUTHORITY','approved run in use for pricing (latest approved period, or authoritative-month cutover still pending)'; END IF;
 IF r.period_start>=v_first AND v_appr IS NULL
    AND NOT EXISTS(SELECT 1 FROM costing_retention.retention_month_release rel WHERE rel.period_start=r.period_start)
  THEN RETURN QUERY SELECT 'MONTH_WITHOUT_FINAL_APPROVAL',r.period_start::text; END IF;
 -- final approved run of a retained authoritative month is kept; earlier approvals/references are removable only once that final run exists
 IF v_appr=p_run AND r.period_start>=v_ws THEN RETURN QUERY SELECT 'RETAINED_FINAL_APPROVED',p_run::text; END IF;
 -- the displayed (non-approved) run of a month inside the retention window is protected; before the first authoritative month
 -- (development-era data) or beyond the window an unapproved displayed draft may go, leaving an explicit "no current run" (R3).
 IF v_disp=p_run AND v_appr IS DISTINCT FROM p_run AND r.period_start>=v_ws
    AND NOT EXISTS(SELECT 1 FROM costing_retention.retention_month_release rel WHERE rel.period_start=r.period_start)   -- explicit owner release accepts losing the only usable result
  THEN RETURN QUERY SELECT 'DISPLAYED_RUN_IN_RETENTION_WINDOW',p_run::text; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM costing.costing_refresh_run x WHERE x.period_start=r.period_start AND x.overall_status IN ('QUEUED','RUNNING'))
  THEN RETURN QUERY SELECT 'ACTIVE_RUN_IN_PERIOD',r.period_start::text; END IF;
 IF EXISTS(SELECT 1 FROM costing.costing_period_refresh_authorization a WHERE a.consumed_by_run_id=p_run)
  THEN RETURN QUERY SELECT 'CONSUMED_REFRESH_AUTHORISATION',p_run::text; END IF;
 IF r.period_start >= date_trunc('month',costing_retention.fn_today_ist())::date
  THEN RETURN QUERY SELECT 'CURRENT_OR_FUTURE_MONTH_PROTECTED',r.period_start::text; END IF;
 -- cross-run dependency: a row of ANOTHER run (or no run) referencing a row of this run in the purgeable closure
 FOR k IN SELECT con.conname,cn.nspname cs,cc.relname ct,ca.attname ccol,pn.nspname ps,pc.relname pt,pa.attname pcol,
            cal.run_column crun,pal.run_column prun,array_length(con.conkey,1) nc
   FROM pg_constraint con JOIN pg_class cc ON cc.oid=con.conrelid JOIN pg_namespace cn ON cn.oid=cc.relnamespace
   JOIN pg_class pc ON pc.oid=con.confrelid JOIN pg_namespace pn ON pn.oid=pc.relnamespace
   JOIN costing_retention.purge_allowlist pal ON pal.table_schema=pn.nspname AND pal.table_name=pc.relname AND pal.classification IN ('SNAPSHOT_PURGEABLE','CACHE_PURGEABLE')
   JOIN costing_retention.purge_allowlist cal ON cal.table_schema=cn.nspname AND cal.table_name=cc.relname
   LEFT JOIN pg_attribute ca ON ca.attrelid=cc.oid AND ca.attnum=con.conkey[1]
   LEFT JOIN pg_attribute pa ON pa.attrelid=pc.oid AND pa.attnum=con.confkey[1]
   WHERE con.contype='f' AND con.confrelid<>'costing.costing_refresh_run'::regclass LOOP
  IF k.nc<>1 THEN RETURN QUERY SELECT 'MULTI_COLUMN_NESTED_FK',k.conname::text; CONTINUE; END IF;
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I c JOIN %I.%I p ON p.%I=c.%I WHERE p.%I=$1 AND c.%I IS DISTINCT FROM $1)',
    k.cs,k.ct,k.ps,k.pt,k.pcol,k.ccol,k.prun,k.crun) INTO x USING p_run;
  IF x THEN RETURN QUERY SELECT 'CROSS_RUN_REFERENCE',k.cs||'.'||k.ct||'.'||k.conname; END IF;
 END LOOP;
END $$;

-- Full verdict = run-specific blockers + schema-wide structural blockers (the planner evaluates the structural part once per plan).
CREATE FUNCTION costing_retention.fn_purge_run_blockers(p_run bigint)
RETURNS TABLE(blocker text,detail text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,costing,costing_retention AS $$
 SELECT * FROM costing_retention.fn_purge_run_specific_blockers(p_run) UNION ALL SELECT * FROM costing_retention.fn_purge_structural_blockers() $$;

-- Dry run: exact run-scoped row counts only for indexed run columns; unindexed relations report NULL (no unbounded scan).
CREATE FUNCTION costing_retention.fn_purge_run_preview(p_run bigint)
RETURNS TABLE(ord int,table_name text,run_column_indexed boolean,rows_for_run bigint,allocated_bytes bigint,est_run_bytes bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,costing,costing_retention AS $$
DECLARE o record; n bigint; ix boolean; sz bigint; tot bigint;
BEGIN
 FOR o IN SELECT * FROM costing_retention.fn_purge_order() LOOP
  SELECT i.run_column_indexed,i.allocated_bytes INTO ix,sz FROM costing_retention.fn_run_linked_inventory() i WHERE i.table_schema=o.table_schema AND i.table_name=o.table_name;
  n:=NULL; IF ix THEN EXECUTE format('SELECT count(*) FROM %I.%I WHERE %I=$1',o.table_schema,o.table_name,o.run_column) INTO n USING p_run; END IF;
  SELECT greatest(c.reltuples,1)::bigint INTO tot FROM pg_class c WHERE c.oid=(quote_ident(o.table_schema)||'.'||quote_ident(o.table_name))::regclass;
  RETURN QUERY SELECT o.ord,o.table_name::text,ix,n,sz,CASE WHEN n IS NULL THEN NULL ELSE (sz::numeric*n/tot)::bigint END;
 END LOOP;
END $$;

-- Terminal guard: preserve the reviewed body, add ONLY a DELETE exception for an authorised purge context.
DO $$ DECLARE v_oid oid; v_def text; v_anchor text; v_n int; pin text:=coalesce(nullif(current_setting('costing_retention.terminal_guard_md5',true),''),'2fc573625296de9ccde5d722fdd4a3de');
BEGIN
 SELECT p.oid INTO v_oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='costing' AND p.proname='fn_enforce_mutable_refresh_run_snapshot';
 IF v_oid IS NULL THEN RAISE EXCEPTION 'R4: terminal snapshot guard not found'; END IF;
 v_def:=pg_get_functiondef(v_oid);
 IF position('is_authorized_purge_delete' IN v_def)>0 THEN RETURN; END IF;
 IF md5(v_def)<>pin THEN RAISE EXCEPTION 'R4: live terminal guard drifted from reviewed pin; re-review before install'; END IF;
 v_def:=replace(v_def,E'\r\n',E'\n');   -- the live body has CRLF line endings; pin was verified on the original bytes above
 v_anchor:=$a$    if v_status not in (
        'QUEUED',
        'RUNNING',
        'FAILED'
    ) then
        raise exception$a$;
 v_n:=(length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor);
 IF v_n<>1 THEN RAISE EXCEPTION 'R4: guard anchor count %',v_n; END IF;
 v_def:=replace(v_def,v_anchor,$r$    if v_status not in ('QUEUED','RUNNING','FAILED')
       and not (tg_op='DELETE' and tg_table_schema='costing' and costing_retention.is_authorized_purge_delete(v_run_id_x,tg_table_name)) then
        raise exception$r$);
 v_def:=replace(v_def,'v_run_id_x','v_refresh_run_id');
 v_def:=replace(v_def,'SET search_path TO ''costing'', ''public'', ''pg_temp''','SET search_path TO ''costing'', ''costing_retention'', ''public'', ''pg_temp''');
 EXECUTE v_def;
END $$;


-- Designated-run guard: preserve the reviewed body, add ONLY a DELETE exception for an authorised purge context (owner decision
-- 25 Nov 2026 permits removing detail of previously approved/reference/revoked runs once pricing authority has moved on).
-- Eligibility is decided by purge_run_step (fn_purge_run_blockers) in the same transaction before any context is written.
DO $$ DECLARE v_oid oid; v_def text; v_anchor text; v_n int; pin text:=coalesce(nullif(current_setting('costing_retention.designated_guard_md5',true),''),'5629ce76254a5ed45cde5529ce91caee');
BEGIN
 SELECT p.oid INTO v_oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='costing' AND p.proname='fn_guard_designated_run_rows';
 IF v_oid IS NULL THEN RAISE EXCEPTION 'R4: designated-run guard not found'; END IF;
 v_def:=pg_get_functiondef(v_oid);
 IF position('is_authorized_purge_delete' IN v_def)>0 THEN RETURN; END IF;
 IF md5(v_def)<>pin THEN RAISE EXCEPTION 'R4: live designated-run guard drifted from reviewed pin; re-review before install'; END IF;
 v_def:=replace(v_def,E'\r\n',E'\n');
 v_anchor:=$a$    if v_des in ('REFERENCE','APPROVED','REVOKED') then
      raise exception 'AU2_DESIGNATED_RUN_IMMUTABLE: run % is %; % on costing.% prohibited', v_run, v_des$a$;
 v_n:=(length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor);
 IF v_n<>1 THEN RAISE EXCEPTION 'R4: designated guard anchor count %',v_n; END IF;
 v_def:=replace(v_def,v_anchor,$r$    if v_des in ('REFERENCE','APPROVED','REVOKED')
       and not (tg_op='DELETE' and tg_table_schema='costing' and costing_retention.is_authorized_purge_delete(v_run,tg_table_name)) then
      raise exception 'AU2_DESIGNATED_RUN_IMMUTABLE: run % is %; % on costing.% prohibited', v_run, v_des$r$);
 v_def:=replace(v_def,'SET search_path TO ''costing'', ''public'', ''pg_temp''','SET search_path TO ''costing'', ''costing_retention'', ''public'', ''pg_temp''');
 EXECUTE v_def;
END $$;

-- Resumable step: deletes up to p_max_rows from the next non-empty purgeable relation (child-first) for ONE run.
-- Each call is one transaction. Final call (all relations empty) verifies zero residual and seals DETAILS_PURGED.
CREATE FUNCTION costing_retention.purge_run_step(p_run bigint,p_max_rows integer DEFAULT 50000) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,costing,costing_retention AS $$
DECLARE r costing.costing_refresh_run; l costing.costing_run_retention_ledger; o record; v_n bigint; v_del bigint; b record; v_rcpt uuid;
        v_removed jsonb; v_digest text; v_total bigint:=0;
        v_batch tid[]; v_parent oid; v_has_child boolean; edge record;
BEGIN
 IF p_max_rows IS NULL OR p_max_rows<1 OR p_max_rows>500000 THEN RAISE EXCEPTION 'PURGE_BAD_BATCH'; END IF;
 SELECT * INTO r FROM costing.costing_refresh_run WHERE id=p_run;
 IF NOT FOUND THEN RAISE EXCEPTION 'PURGE_RUN_NOT_FOUND %',p_run; END IF;
 -- serialise with approval / lock / supersession of the same period (same key as public.rpc_costing_approve_run) and other purges
 PERFORM pg_advisory_xact_lock(hashtextextended('cost-period-governance:'||r.period_start::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('costing-retention-purge:'||p_run::text,0));
 LOCK TABLE costing_retention.retention_policy, costing_retention.consumer_hold,
   costing_retention.purge_allowlist IN SHARE MODE;
 SELECT * INTO l FROM costing.costing_run_retention_ledger WHERE refresh_run_id=p_run FOR UPDATE;
 FOR b IN SELECT * FROM costing_retention.fn_purge_run_blockers(p_run) WHERE NOT (blocker='ALREADY_PURGED') LOOP
  -- a run already PURGE_IN_PROGRESS keeps being blocked only by hard blockers; none of them is state-based
  RAISE EXCEPTION 'PURGE_BLOCKED run %: % (%)',p_run,b.blocker,b.detail USING errcode='P0001';
 END LOOP;
 IF l.detail_state='DETAILS_PURGED' THEN RETURN jsonb_build_object('run',p_run,'done',true,'already_purged',true); END IF;
 IF NOT EXISTS (SELECT 1 FROM costing_retention.retention_policy pol
                WHERE pol.purge_enabled OR pol.pilot_run_id=p_run)
 THEN RAISE EXCEPTION 'PURGE_DISABLED_FOR_RUN %',p_run; END IF;
 IF l.detail_state NOT IN ('PURGE_IN_PROGRESS','DETAILS_UNVERIFIED','DETAILS_AVAILABLE','DETAILS_INCOMPLETE') THEN RAISE EXCEPTION 'PURGE_BAD_STATE %',l.detail_state; END IF;
 IF l.detail_state<>'PURGE_IN_PROGRESS' THEN UPDATE costing.costing_run_retention_ledger SET detail_state='PURGE_IN_PROGRESS',retention_decision='ELIGIBLE',last_blocker=NULL WHERE refresh_run_id=p_run; END IF;
 v_rcpt:=coalesce((SELECT s.purge_receipt_id FROM costing_retention.purge_step_receipt s WHERE s.refresh_run_id=p_run ORDER BY s.id LIMIT 1),gen_random_uuid());
 FOR o IN SELECT * FROM costing_retention.fn_purge_order() LOOP
  EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM %I.%I WHERE %I=$1 LIMIT 1) q',o.table_schema,o.table_name,o.run_column) INTO v_n USING p_run;
  CONTINUE WHEN v_n=0;
  -- Pin this parent relation against concurrent constraint changes. The child
  -- lock drains earlier writes and prevents new matching rows between proof and delete.
  EXECUTE format('LOCK TABLE %I.%I IN ROW EXCLUSIVE MODE',o.table_schema,o.table_name);
  v_parent:=to_regclass(format('%I.%I',o.table_schema,o.table_name));
  EXECUTE format('SELECT ARRAY(SELECT ctid FROM %I.%I WHERE %I=$1 LIMIT $2 FOR UPDATE)',
    o.table_schema,o.table_name,o.run_column) INTO v_batch USING p_run,p_max_rows;
  FOR edge IN
   SELECT k.oid,k.conname,n.nspname,cc.relname,ca.attname child_key,pa.attname parent_key
   FROM pg_constraint k JOIN pg_class cc ON cc.oid=k.conrelid
   JOIN pg_namespace n ON n.oid=cc.relnamespace
   JOIN pg_attribute ca ON ca.attrelid=k.conrelid AND ca.attnum=k.conkey[1]
   JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=k.confkey[1]
   WHERE k.contype='f' AND k.confrelid=v_parent AND k.confdeltype IN ('c','n','d')
   ORDER BY k.conrelid,k.oid
  LOOP
   IF NOT costing_retention.fn_is_pinned_cascade(edge.oid)
      OR current_setting('transaction_isolation') <> 'read committed'
   THEN RAISE EXCEPTION 'PURGE_UNSAFE_CASCADE %',edge.conname; END IF;
   EXECUTE format('LOCK TABLE %I.%I IN SHARE MODE',edge.nspname,edge.relname);
   EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I p JOIN %I.%I c ON c.%I=p.%I WHERE p.ctid=ANY($1))',
     o.table_schema,o.table_name,edge.nspname,edge.relname,edge.child_key,edge.parent_key)
     INTO v_has_child USING v_batch;
   IF v_has_child THEN RAISE EXCEPTION 'PURGE_CASCADE_CHILD_PRESENT %',edge.conname; END IF;
  END LOOP;
  INSERT INTO costing_retention.purge_context(backend_pid,transaction_id,refresh_run_id,table_name)
   VALUES(pg_backend_pid(),pg_current_xact_id(),p_run,o.table_name);
  EXECUTE format('WITH d AS (DELETE FROM %I.%I WHERE ctid=ANY($2) AND %I=$1 RETURNING 1) SELECT count(*) FROM d',
    o.table_schema,o.table_name,o.run_column) INTO v_del USING p_run,v_batch;
  DELETE FROM costing_retention.purge_context WHERE backend_pid=pg_backend_pid() AND transaction_id=pg_current_xact_id();
  IF v_del=0 THEN   -- a guard (possibly a silent-skip BEFORE trigger) prevented deletion although rows exist: fail closed
   RAISE EXCEPTION 'PURGE_NO_PROGRESS: % rows exist for run % in %.% but none could be deleted',v_n,p_run,o.table_schema,o.table_name; END IF;
  EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM %I.%I WHERE %I=$1 LIMIT 1) q',o.table_schema,o.table_name,o.run_column) INTO v_n USING p_run;
  INSERT INTO costing_retention.purge_step_receipt(purge_receipt_id,refresh_run_id,table_name,deleted_rows,residual_after,kind)
   VALUES(v_rcpt,p_run,o.table_name,v_del,v_n,'STEP');
  RETURN jsonb_build_object('run',p_run,'done',false,'table',o.table_name,'deleted',v_del,'table_has_more',v_n>0,'receipt',v_rcpt);
 END LOOP;
 -- nothing left anywhere: independent verification, then seal.
 FOR o IN SELECT * FROM costing_retention.fn_purge_order() LOOP
  EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM %I.%I WHERE %I=$1 LIMIT 1) q',o.table_schema,o.table_name,o.run_column) INTO v_n USING p_run;
  IF v_n<>0 THEN RAISE EXCEPTION 'PURGE_RESIDUAL % in %',v_n,o.table_name; END IF;
 END LOOP;
 SELECT coalesce(jsonb_object_agg(t,s),'{}'::jsonb),coalesce(sum(s),0) INTO v_removed,v_total
  FROM (SELECT table_name t,sum(deleted_rows) s FROM costing_retention.purge_step_receipt WHERE refresh_run_id=p_run AND kind='STEP' GROUP BY table_name) q;
 v_digest:=encode(sha256(convert_to(p_run::text||'|'||v_removed::text||'|zero-residual',  'UTF8')),'hex');
 INSERT INTO costing_retention.purge_step_receipt(purge_receipt_id,refresh_run_id,table_name,deleted_rows,residual_after,kind)
  VALUES(v_rcpt,p_run,'*',v_total,0,'FINAL');
 UPDATE costing.costing_run_retention_ledger SET detail_state='DETAILS_PURGED',details_purged_at=clock_timestamp(),purge_receipt_id=v_rcpt,
   removed_row_counts=v_removed,verification_digest=v_digest,retention_decision='RETAIN',retention_reason='Verified zero residual detail; governance and run identity preserved' WHERE refresh_run_id=p_run;
 RETURN jsonb_build_object('run',p_run,'done',true,'total_deleted',v_total,'removed',v_removed,'receipt',v_rcpt,'verification_digest',v_digest);
END $$;
REVOKE ALL ON FUNCTION costing_retention.fn_is_pinned_cascade(oid),costing_retention.fn_fk_index_covers(oid,smallint[]),costing_retention.fn_today_ist(),costing_retention.fn_run_linked_inventory(),costing_retention.fn_purge_structural_blockers(),costing_retention.fn_purge_order(),
 costing_retention.fn_purge_run_specific_blockers(bigint),costing_retention.fn_purge_run_blockers(bigint),costing_retention.fn_purge_run_preview(bigint),costing_retention.purge_run_step(bigint,integer)
 FROM PUBLIC,anon,authenticated,service_role;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sasv_retention_executor') THEN
  GRANT USAGE ON SCHEMA costing_retention TO sasv_retention_executor;
  GRANT EXECUTE ON FUNCTION costing_retention.fn_purge_run_blockers(bigint),costing_retention.fn_purge_run_preview(bigint),costing_retention.purge_run_step(bigint,integer) TO sasv_retention_executor;
 END IF;
END $$;
COMMIT;
