-- Periodic report payload compaction (#641, R3 server package, part 3 of 3).
--
-- WHY.  Measured on production (monthly report, 25 Dec 2026): the document is 11.9 MB.  Two sections carry 80% of it: `pipeline` (2,688 rows, 4.99 MB) and `material_shortages`
-- (4.62 MB, of which 5,944 constraint lines are 3.67 MB).  Inside them the bulk is repetition, not information:
--   * pipeline.material_issue_reference is 2.03 MB (41%): the cost reference object is IDENTICAL in all 2,688 rows (344 KB); basis, currency, status and value are the same in
--     2,616 of 2,688 rows; packed_stock_reference has 9 distinct values in 2,688 rows (391 KB);
--   * numerics carry up to 100 trailing zeros (remaining_bulk_reference_value alone is 363 KB; available, required and shortage another 600 KB);
--   * refreshed_at and snapshot_refreshed_at are identical in all 5,944 constraint lines (404 KB).
--
-- WHAT.  Two additive, lossless steps applied by periodic_private.compact_section_v1(key, data) at the end of section_v1, for the pipeline and material_shortages sections only:
--   1. trim_scale on the four long numerics (the same numbers; JSON number text without trailing zeros);
--   2. defaults-and-residuals encoding of row arrays with 20 rows or more: each key present in EVERY row whose most common value occurs at least twice moves to
--      `row_defaults` once, and a row keeps the key only when its value differs.  Marked `rows_encoding: "DEFAULTS_V1"`.
-- CAPABILITY NEGOTIATION.  The compact form is a TRANSPORT representation of the one canonical calculation, sent ONLY to a caller that asks for it with the request header
-- `X-Report-Encoding: defaults-v1` (PostgREST exposes it as request.headers; the header passes browser CORS on the production API, verified).  Every other caller (cached PWA clients,
-- already-open sessions, existing Electron installations, any script) sends no such header and receives byte-for-byte the representation it always received: both steps above are skipped
-- entirely for it (trim_scale included).  No RPC signature changes, so there is no PostgREST overload.  An unreadable or unknown header value means the original representation.
-- Nothing is truncated, no evidence state is removed, UNAVAILABLE blocks are kept.  A section with fewer than 20 rows, or any failure of the compaction, is returned exactly as before.
-- Exception diagnostics are not in the report document (periodic_private.render never calls that section); no table, cache or snapshot is added; no timeout is changed.
--
-- DEPLOYMENT ORDER.  Safe before any client is published: callers without the header are unaffected.  The new client sends the header and restores the rows once on receipt.
-- Rollback restores section_v1 from the pre-image captured here (app_private.r3_rollback_defs part 3), in reverse order: this part before part 2.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';

DO $guard$
DECLARE fn constant regprocedure:='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'; d text;
BEGIN
 CREATE TABLE IF NOT EXISTS app_private.r3_rollback_defs(part int NOT NULL, signature text NOT NULL, definition text NOT NULL, def_md5 text NOT NULL,
   acl text, captured_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(part,signature));
 REVOKE ALL ON app_private.r3_rollback_defs FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=3) THEN RAISE NOTICE 'R3 part 3 already applied'; RETURN; END IF;
 d:=pg_get_functiondef(fn);
 -- the production pre-image (part 2 not applied) or the exact result of part 2
 IF md5(d) IS DISTINCT FROM '4deba97365d13ff50d718b973df7689f'
    AND NOT (EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=2) AND position('material_quantities' in d)>0) THEN
  RAISE EXCEPTION 'R3 part 3: section_v1 is neither the production pre-image nor the result of R3 part 2 (md5 %)', md5(d);
 END IF;
 INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5,acl) VALUES(3,fn::text,d,md5(d),(SELECT proacl::text FROM pg_proc WHERE oid=fn));
END $guard$;

-- keys of one nested level are described by p_spec: {"key": {nested spec of that key}, ...}.  Returns {"d": {"p": plain defaults, "n": {key: child d}}, "r": residual rows}.
CREATE OR REPLACE FUNCTION periodic_private.factor_v1(p_objs jsonb, p_spec jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
DECLARE n int; cur jsonb; d jsonb:='{"p":{},"n":{}}'::jsonb; plain jsonb; nk text; sf jsonb;
BEGIN
 IF jsonb_typeof(p_objs) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('d',d,'r',p_objs); END IF;
 n:=jsonb_array_length(p_objs);
 IF n<2 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_objs) o WHERE jsonb_typeof(o) IS DISTINCT FROM 'object') THEN RETURN jsonb_build_object('d',d,'r',p_objs); END IF;
 cur:=p_objs;
 FOR nk IN SELECT jsonb_object_keys(p_spec) LOOP
  IF (SELECT count(*) FROM jsonb_array_elements(cur) o WHERE jsonb_typeof(o->nk)='object')<>n THEN CONTINUE; END IF;
  sf:=periodic_private.factor_v1((SELECT jsonb_agg(o->nk ORDER BY ord) FROM jsonb_array_elements(cur) WITH ORDINALITY t(o,ord)),p_spec->nk);
  IF sf->'d' = '{"p":{},"n":{}}'::jsonb THEN CONTINUE; END IF;
  d:=jsonb_set(d,ARRAY['n',nk],sf->'d');
  cur:=(SELECT jsonb_agg(CASE WHEN u.r='{}'::jsonb THEN t.o-nk ELSE jsonb_set(t.o,ARRAY[nk],u.r) END ORDER BY t.ord)
        FROM jsonb_array_elements(cur) WITH ORDINALITY t(o,ord) JOIN jsonb_array_elements(sf->'r') WITH ORDINALITY u(r,ord2) ON t.ord=u.ord2);
 END LOOP;
 WITH kv AS (SELECT e.key,e.value FROM jsonb_array_elements(cur) o, jsonb_each(o.value) e WHERE NOT (p_spec ? e.key)),
  common AS (SELECT key FROM kv GROUP BY key HAVING count(*)=n),
  g AS (SELECT key,value,count(*) c FROM kv WHERE key IN (SELECT key FROM common) GROUP BY key,value),
  m AS (SELECT DISTINCT ON (key) key,value,c FROM g ORDER BY key,c DESC,value::text)
 SELECT coalesce(jsonb_object_agg(key,value) FILTER (WHERE c>=2),'{}'::jsonb) INTO plain FROM m;
 IF plain<>'{}'::jsonb THEN
  d:=jsonb_set(d,'{p}',plain);
  cur:=(SELECT jsonb_agg(o.value-coalesce((SELECT array_agg(e.key) FROM jsonb_each(plain) e WHERE e.value=o.value->e.key),ARRAY[]::text[]) ORDER BY o.ord)
        FROM jsonb_array_elements(cur) WITH ORDINALITY o(value,ord));
 END IF;
 RETURN jsonb_build_object('d',d,'r',cur);
END $f$;

-- the same restoration the client performs (kept in the database so the acceptance and the production dry run can prove the round trip)
CREATE OR REPLACE FUNCTION periodic_private.unfactor_v1(p_row jsonb, p_d jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
DECLARE out jsonb:=coalesce(p_d->'p','{}'::jsonb)||p_row; nk text;
BEGIN
 FOR nk IN SELECT jsonb_object_keys(coalesce(p_d->'n','{}'::jsonb)) LOOP
  out:=jsonb_set(out,ARRAY[nk],periodic_private.unfactor_v1(coalesce(p_row->nk,'{}'::jsonb),p_d->'n'->nk));
 END LOOP;
 RETURN out;
END $f$;

CREATE OR REPLACE FUNCTION periodic_private.trim_numbers_v1(p_rows jsonb, p_keys text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
 SELECT coalesce(jsonb_agg(o.value||coalesce((SELECT jsonb_object_agg(k,to_jsonb(trim_scale((o.value->>k)::numeric))) FROM unnest(p_keys) k
          WHERE jsonb_typeof(o.value->k)='number'),'{}'::jsonb) ORDER BY o.ord),'[]'::jsonb)
 FROM jsonb_array_elements(p_rows) WITH ORDINALITY o(value,ord)
$f$;

CREATE OR REPLACE FUNCTION periodic_private.compact_rows_v1(p_obj jsonb, p_path text[], p_keys text[], p_spec jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
DECLARE rows_ jsonb:=p_obj#>p_path; f jsonb; holder jsonb;
BEGIN
 IF jsonb_typeof(rows_) IS DISTINCT FROM 'array' OR jsonb_array_length(rows_)<20 THEN RETURN p_obj; END IF;
 rows_:=periodic_private.trim_numbers_v1(rows_,p_keys);
 f:=periodic_private.factor_v1(rows_,p_spec);
 IF f->'d'='{"p":{},"n":{}}'::jsonb THEN RETURN jsonb_set(p_obj,p_path,rows_); END IF;
 holder:=CASE WHEN cardinality(p_path)=1 THEN p_obj ELSE p_obj#>p_path[1:cardinality(p_path)-1] END;
 holder:=jsonb_set(holder,ARRAY[p_path[cardinality(p_path)]],f->'r')||jsonb_build_object('row_defaults',f->'d','rows_encoding','DEFAULTS_V1');
 RETURN CASE WHEN cardinality(p_path)=1 THEN holder ELSE jsonb_set(p_obj,p_path[1:cardinality(p_path)-1],holder) END;
END $f$;

CREATE OR REPLACE FUNCTION periodic_private.accepts_defaults_v1() RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
BEGIN
 RETURN lower(coalesce(nullif(current_setting('request.headers',true),'')::jsonb->>'x-report-encoding','')) = 'defaults-v1';
EXCEPTION WHEN OTHERS THEN RETURN false;
END $f$;

CREATE OR REPLACE FUNCTION periodic_private.compact_section_v1(p_key text, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
DECLARE v jsonb:=p_data;
BEGIN
 IF NOT periodic_private.accepts_defaults_v1() OR v IS NULL OR jsonb_typeof(v)<>'object' OR v ? 'rows_encoding' THEN RETURN p_data; END IF;
 BEGIN
  IF p_key='pipeline' THEN
   v:=periodic_private.compact_rows_v1(v,ARRAY['rows'],ARRAY['remaining_bulk_reference_value'],
        '{"material_issue_reference":{"RM":{},"PM":{}},"packed_stock_reference":{}}'::jsonb);
  ELSIF p_key='material_shortages' THEN
   v:=periodic_private.compact_rows_v1(v,ARRAY['rows'],ARRAY['available','required','shortage'],'{}'::jsonb);
   v:=periodic_private.compact_rows_v1(v,ARRAY['blocker_evidence','rows'],ARRAY[]::text[],'{}'::jsonb);
   v:=periodic_private.compact_rows_v1(v,ARRAY['independent_material_evidence','rows'],ARRAY[]::text[],'{}'::jsonb);
  END IF;
  RETURN v;
 EXCEPTION WHEN OTHERS THEN
  RETURN p_data; -- lossless fallback: the uncompacted section, unchanged
 END;
END $f$;
REVOKE ALL ON FUNCTION periodic_private.accepts_defaults_v1() FROM PUBLIC;
REVOKE ALL ON FUNCTION periodic_private.factor_v1(jsonb,jsonb), periodic_private.unfactor_v1(jsonb,jsonb), periodic_private.trim_numbers_v1(jsonb,text[]),
  periodic_private.compact_rows_v1(jsonb,text[],text[],jsonb), periodic_private.compact_section_v1(text,jsonb) FROM PUBLIC;

DO $patch$
DECLARE fn constant regprocedure:='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'; d text; acl text; n int;
 o constant text:=' RETURN envelope||jsonb_build_object(''status'',s,''scope'',scope,''from'',f,''to'',d,''source'',src,''reason'',reason,''data'',v);';
 nw constant text:=' v:=periodic_private.compact_section_v1(k,v);'||E'\n'||o;
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid=fn;
 d:=pg_get_functiondef(fn);
 IF position('periodic_private.compact_section_v1(k,v)' in d)>0 THEN RAISE NOTICE 'section_v1 already compacts'; RETURN; END IF;
 n:=(length(d)-length(replace(d,o,'')))/length(o);
 IF n<>1 THEN RAISE EXCEPTION 'section_v1 compaction anchor found % times, expected once', n; END IF;
 EXECUTE replace(d,o,nw);
 IF (SELECT proacl::text FROM pg_proc WHERE oid=fn) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
 IF position('periodic_private.compact_section_v1(k,v)' in pg_get_functiondef(fn))=0 THEN RAISE EXCEPTION 'section_v1 does not compact'; END IF;
END $patch$;
