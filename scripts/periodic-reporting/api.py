"""Loopback PostgREST test with disposable principals and ephemeral signing key."""
import base64
import hashlib
import hmac
import json
import os
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

key = secrets.token_hex(32)
base = "http://127.0.0.1:31573"
env = dict(os.environ, PGRST_SERVER_HOST="127.0.0.1", PGRST_SERVER_PORT="31573",
           PGRST_DB_ANON_ROLE="anon", PGRST_JWT_SECRET=key, PGRST_DB_SCHEMAS="public")


def encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def request(name, body, identity=1, expected=200, error_code=None):
    headers = {"Content-Type": "application/json"}
    if identity:
        claims = {"role": "authenticated",
                  "exp": int(time.time()) + 90}
        claims["sub"] = f"00000000-0000-0000-0000-{identity:012d}"
        data = encode(b'{"alg":"HS256","typ":"JWT"}') + b"." + encode(json.dumps(claims).encode())
        signature = encode(hmac.new(key.encode(), data, hashlib.sha256).digest())
        headers["Authorization"] = "Bearer " + (data + b"." + signature).decode()
    req = urllib.request.Request(base + "/rpc/ei_periodic_" + name + "_v1", json.dumps(body).encode(), headers)
    try:
        response = urllib.request.urlopen(req, timeout=40)
    except urllib.error.HTTPError as exc:
        response = exc
    with response:
        result = json.load(response)
        assert response.status == expected or (expected == 500 and response.status == 400), (identity, response.status, result)
        if expected != 200:
            assert result["code"] == (error_code or ("55000" if expected == 500 else "42501")), result
        return result


process = subprocess.Popen([sys.argv[1]], env=env)
try:
    for _ in range(100):
        try:
            with urllib.request.urlopen(base + "/", timeout=1):
                break
        except urllib.error.URLError:
            time.sleep(.1)
    else:
        raise RuntimeError("PostgREST did not start")
    month = dict(p_kind="monthly", p_end="2026-11-30")
    for who in [None, 3]:
        request("report_context", month, who, 403 if who else 401)
    request("generate", month, 2, 403)
    for who in [None, 2, 3]:
        request("report_document", month, who, 403 if who else 401)
    assert request("report_section", dict(month, p_section="collections"), 2)["status"] == "WITHHELD"
    for kind, day in [("daily", "2026-12-14"), ("weekly", "2026-12-13"), ("monthly", "2026-11-30")]:
        args = dict(p_kind=kind, p_end=day)
        context = request("report_context", args)
        assert context["kind"] == kind
        planned = ["payments", "collections"] + (["profitability"] if kind == "monthly" else [])
        for section in planned:
            part = request("report_section", dict(args, p_section=section))
            assert part["status"] == "COMING_SOON" and part["data"] is None
            assert part["reason"] == "SOURCE_INTEGRATION_PENDING"
        on_demand = request("report_document", args)
        assert on_demand["generation_state"] == "ON_DEMAND"
        assert on_demand["audience"] == "REQUESTER_ONLY"
        assert on_demand["report_id"] == context["report_id"]
        assert not any(k in on_demand for k in ("snapshot_id", "published_at", "publication_state", "capabilities"))
        assert all(on_demand["sections"][k]["status"] == "COMING_SOON" for k in planned)
        start = time.monotonic()
        ref = dict(p_snapshot=request("generate", args))
        elapsed = time.monotonic() - start
        print(kind, "generation seconds", round(elapsed, 3))
        assert kind != "monthly" or elapsed >= 9
        doc = request("retrieve", ref)
        assert doc["report_id"] == context["report_id"] and doc["publication_state"] == "DRAFT"
        assert "wip" not in doc["sections"]
        request("retrieve", ref, 2, 403)
        request("publish", ref, 2, 403)
        assert request("page", dict(ref, p_section="payments"))["status"] == "COMING_SOON"
        assert request("publish", ref) == request("publish", ref)
        assert request("retrieve", ref)["publication_state"] == "PUBLISHED"
    wip = dict(month, p_kind="wip")
    assert request("report_section", dict(wip, p_section="wip"))["status"] == "UNAVAILABLE"
    request("generate", wip, 1, 500)
    request("report_document", wip, 1, 500)
    print("All seven RPCs passed, with issuer isolation and separate WIP gate")
finally:
    process.terminate()
    process.wait(timeout=10)

# Test the new overload with signed HTTP without modifying the original fixture
# database or its snapshot count. PostgreSQL service is disposable CI only.
def psql(database, *args):
    subprocess.run(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-d", database, *args], check=True)

uri = urllib.parse.urlsplit(env["PGRST_DB_URI"])
assert uri.path == "/postgres" and uri.hostname in ("localhost", "127.0.0.1"), "disposable loopback fixture only"
psql("postgres", "-c", "CREATE DATABASE bank_http_fixture TEMPLATE postgres")
bank_process = None
try:
    psql("bank_http_fixture", "-f", "bank-http-fixture.sql")
    bank_env = dict(env, PGRST_DB_URI=urllib.parse.urlunsplit(uri._replace(path="/bank_http_fixture")))
    bank_process = subprocess.Popen([sys.argv[1]], env=bank_env)
    for _ in range(100):
        try:
            with urllib.request.urlopen(base + "/", timeout=1):
                break
        except urllib.error.URLError:
            time.sleep(.1)
    else:
        raise RuntimeError("Bank PostgREST fixture did not start")
    wip = dict(p_kind="wip", p_end="2026-11-30")
    for stages, total in [(["WIP"], 17), (["FG_BULK"], 15), (["BOTTLED"], 28),
                          (["WIP", "FG_BULK"], 32), (["WIP", "BOTTLED"], 45),
                          (["FG_BULK", "BOTTLED"], 43), (["WIP", "FG_BULK", "BOTTLED"], 60)]:
        doc = request("report_document", dict(wip, p_stages=stages))
        data = doc["sections"]["wip"]["data"]
        assert doc["generation_state"] == "ON_DEMAND" and doc["sections"]["wip"]["status"] == "CERTIFIED"
        assert data["bank_total"] == total and data["selected_stages"] == stages
        assert data["bank_issue_allowed"] and len(data["rows"]) == len(stages)
        assert not any(k in doc for k in ("snapshot_id", "publication_state", "bank_stages"))
    assert request("report_document", wip)["sections"]["wip"]["data"]["bank_total"] == 60
    for stages in [[], ["UNKNOWN"], "WIP"]:
        request("report_document", dict(wip, p_stages=stages), expected=400, error_code="22023")
    for who in [None, 2, 3]:
        request("report_document", dict(wip, p_stages=["FG_BULK"]), who, 403 if who else 401)
    daily = dict(p_kind="daily", p_end="2026-12-14")
    data = request("report_document", daily)["sections"]["pipeline"]["data"]["active_queue_coverage"]
    assert data["active_pipeline_rows"] == 8 and data["matched_queue_rows"] == 2
    assert data["physical_stoppage_count"] is None
    assert "active_queue_coverage" not in (request("report_section", dict(daily, p_section="pipeline"), 2)["data"] or {})
    request("report_document", dict(daily, p_stages=["WIP"]), expected=400, error_code="22023")
    for kind, day in [("daily","2026-12-14"),("weekly","2026-12-13"),("monthly","2026-11-30")]:
        args = dict(p_kind=kind,p_end=day)
        doc = request("report_document", args)
        material = doc["sections"]["material_shortages"]["data"]
        evidence = material["independent_material_evidence"]
        assert evidence["identity_reconciled"] and evidence["active_batches"] == 8
        assert evidence["state"] == "PLANNING_EVIDENCE_ONLY"
        assert evidence["physical_shortage_count"] is None and evidence["work_stoppage_count"] is None
        assert len(evidence["rows"]) == 8 and len(evidence["missing_basis"]) == 2
        assert sum(x["batches"] for x in evidence["rm_status_counts"]) == 8
        assert sum(x["batches"] for x in evidence["pm_status_counts"]) == 8
        assert all(x["assessment"] != "PHYSICAL_SHORTAGE" for x in material["rows"])
        preview = request("report_section", dict(args,p_section="material_shortages"))
        pe = preview["data"]["independent_material_evidence"]
        assert pe["rows"] is None and not pe["rows_included"]
        assert pe["stages"] == evidence["stages"] and pe["rm_status_counts"] == evidence["rm_status_counts"]
        restricted = request("report_section", dict(args,p_section="material_shortages"),2)
        assert restricted["status"] == "WITHHELD" and restricted["data"] is None
    print("INDEPENDENT_MATERIAL_REPORT_SIGNED_HTTP_PASS")
    # ---- Lagging sales source (issue 641) through signed HTTP: latest mapped date 17 Dec in this fixture ----
    def sec(kind, day, name, who=1):
        return request("report_section", dict(p_kind=kind, p_end=day, p_section=name), who)
    doc = request("report_document", dict(p_kind="daily", p_end="2026-12-18"))
    assert doc["generation_state"] == "ON_DEMAND" and doc["to"] == "2026-12-18"
    t = doc["sections"]["sales_territory"]
    assert t["status"] == "UNAVAILABLE" and t["reason"] == "SALES_NOT_AVAILABLE_FOR_PERIOD" and t["to"] == "2026-12-18" and not (t["data"].get("rows"))
    assert t["data"]["source_availability"]["state"] == "NOT_AVAILABLE_FOR_PERIOD" and t["data"]["source_availability"]["latest_mapped_date"] == "2026-12-17"
    assert doc["sections"]["sales_comparison"]["reason"] == "ANCHOR_NOT_AVAILABLE" and doc["sections"]["sales_comparison"]["status"] == "UNAVAILABLE"
    assert doc["sections"]["sales_coverage"]["status"] == "PARTIAL" and doc["sections"]["sales_coverage"]["data"]["days_not_yet_available"] == ["2026-12-18"]
    assert doc["sections"]["sales"]["status"] != "PROVISIONAL" and doc["sections"]["sales"]["reason"] == "SALES_NOT_AVAILABLE_FOR_PERIOD"
    prior = sec("daily", "2026-12-17", "sales_territory")
    assert prior["status"] == "PARTIAL" and prior["reason"] == "NOT_CERTIFIED" and prior["data"]["source_availability"]["state"] == "AVAILABLE_THROUGH_REQUEST"
    request("report_document", dict(p_kind="daily", p_end="2027-12-18"), expected=400, error_code="22023")
    request("report_document", dict(p_kind="weekly", p_end="2026-12-12"), expected=400, error_code="22023")
    for who in [None, 2, 3]:
        request("report_document", dict(p_kind="daily", p_end="2026-12-18"), who, 403 if who else 401)
    # Partial weekly: source ends Thu 10 Dec, period ends Sun 13 Dec.
    psql("bank_http_fixture", "-c", "DELETE FROM public.v_sales_daily_normalized WHERE sales_date > date '2026-12-10'")
    wk = request("report_document", dict(p_kind="weekly", p_end="2026-12-13"))
    t = wk["sections"]["sales_territory"]
    assert t["status"] == "PARTIAL" and t["reason"] == "SALES_SOURCE_LAGS_REQUESTED_PERIOD" and t["to"] == "2026-12-13"
    assert t["data"]["source_availability"]["source_through"] == "2026-12-10" and len(t["data"]["unassigned_reasons"]) == 3
    assert len(wk["sections"]["sales_coverage"]["data"]["days_not_yet_available"]) == 3
    assert wk["sections"]["sales"]["reason"] == "SALES_SOURCE_LAGS_REQUESTED_PERIOD" and wk["sections"]["sales_comparison"]["status"] == "UNAVAILABLE"
    # Partial monthly: source ends 20 Nov, period ends 30 Nov; and monthly with no sales history at all.
    psql("bank_http_fixture", "-c", "DELETE FROM public.v_sales_daily_normalized WHERE sales_date > date '2026-11-20'")
    mo = request("report_document", dict(p_kind="monthly", p_end="2026-11-30"))
    t = mo["sections"]["sales_territory"]
    assert t["status"] == "PARTIAL" and t["reason"] == "SALES_SOURCE_LAGS_REQUESTED_PERIOD" and t["data"]["source_availability"]["source_through"] == "2026-11-20"
    assert mo["sections"]["sales"]["status"] != "PROVISIONAL"
    psql("bank_http_fixture", "-c", "DELETE FROM public.v_sales_daily_normalized")
    mo = request("report_document", dict(p_kind="monthly", p_end="2026-11-30"))
    assert mo["sections"]["sales_territory"]["status"] == "UNAVAILABLE" and mo["sections"]["sales_territory"]["data"]["source_availability"]["state"] == "NO_SALES_DATA"
    psql("bank_http_fixture", "-c", "INSERT INTO public.v_sales_daily_normalized SELECT g::date FROM generate_series(date '2026-10-01', date '2026-12-17', interval '1 day') g")
    print("LAGGING_SALES_SIGNED_HTTP_PASS")

    trial = request("manufacturing_trial", {"p_stages":["FG_BULK","BOTTLED"]})
    assert trial["bank_issue_allowed"] is False and trial["bank_total"] is None
    assert trial["selected_stages"] == ["FG_BULK","BOTTLED"] and len(trial["rows"]) == 2
    assert len(request("manufacturing_trial", {})["rows"]) == 3
    request("manufacturing_trial", {"p_stages":[]}, expected=400, error_code="22023")
    for who in [None, 2, 3]:
        request("manufacturing_trial", {"p_stages":["WIP"]}, who, 403 if who else 401)
    # ---- Departmental statement through signed HTTP (after the current-observation assertions above) ----
    psql("bank_http_fixture", "-f", "departmental-fixture-data.sql")
    combos = [["WIP"], ["FG_BULK"], ["BOTTLED"], ["WIP", "FG_BULK"], ["WIP", "BOTTLED"], ["FG_BULK", "BOTTLED"], ["WIP", "FG_BULK", "BOTTLED"]]
    oct_ = dict(p_kind="wip", p_end="2026-10-31")

    def dept(args, stages, who=1):
        doc = request("report_document", dict(args, p_stages=stages), who)
        sec = doc["sections"]["wip"]
        assert sec["status"] == "AVAILABLE" and doc["generation_state"] == "ON_DEMAND" and not any(k in doc for k in ("snapshot_id", "publication_state"))
        data = sec["data"]
        assert data["contract"] == "DEPARTMENTAL_MANUFACTURING_STATEMENT_V1" and data["bank_issue_allowed"] is False
        assert "bank_total" not in data and data["selected_stages"] == stages
        assert set(data["stage_status"]) == set(stages)
        assert all(r["stage"] in stages for r in data["rows"])
        vt = data["valuation_totals"]  # classification (#641 follow-up): every row classified, WIP never in a total
        assert vt["contract"] == "DEPARTMENTAL_VALUATION_CLASSES_V1" and vt["wip_estimate_included"] is False
        assert all(r.get("valuation_class") for r in data["rows"])
        assert all(r["valuation_class"] == "STANDARD_COST_ESTIMATE" for r in data["rows"] if r["stage"] == "WIP")
        assert vt["established_and_provisional_total"] is None or (vt["unavailable_lines"] == 0 and vt["excluded_exception_keys"] == 0)
        return data

    for stages in combos:  # draft run; WIP is not established for October, so no combination with WIP can total
        if stages == ["WIP"]:  # nothing can be established: the legacy answer, never a zero statement
            request("report_document", dict(oct_, p_stages=stages), expected=500)
            continue
        data = dept(oct_, stages)
        assert data["valuation"]["basis"] == "DRAFT_RUN" and data["valuation"]["rate_run_id"] == 170
        if "WIP" in stages:
            assert data["stage_status"]["WIP"] == {"status": "NOT_ESTABLISHED", "reason": "NO_MONTH_END_CAPTURE"}
            assert not any(r["stage"] == "WIP" for r in data["rows"])
        if "WIP" in stages or "FG_BULK" in stages:
            assert data["totals_complete"] is False and data["statement_total"] is None, stages
        if stages == ["BOTTLED"]:
            assert data["totals_complete"] is True and data["statement_total"] == 51 and data["stage_totals"]["BOTTLED"] == 51
        if "FG_BULK" in stages:  # late posting, missing identity, excluded negative lineage key: never a complete stage
            fg = data["stage_status"]["FG_BULK"]
            assert fg["status"] == "AVAILABLE" and fg["complete"] is False and fg["excluded_exception_keys"] == 1 and fg["unvalued_lines"] == 2
            assert data["stage_totals"]["FG_BULK"] is None
            assert any(r["unvalued_reason"] == "RECORDED_AND_BUSINESS_DATE_BALANCE_DIFFER" and r["quantity"] is None and r["value_exact"] is None for r in data["rows"])
        if stages == ["WIP", "BOTTLED"]:  # available stage keeps its own scope-labelled subtotal
            assert data["evidenced_scope"] == {"stages": ["BOTTLED"], "total": 51, "covers_all_selected": False}
    # Approved rates take priority for the same cutoff.
    psql("bank_http_fixture", "-c", "UPDATE costing.v_costing_period_run_status SET approved_run_id=171,approved_at=now(),approved_run_valuation_date='2026-10-31',official_valuation_date='2026-10-31' WHERE period_start='2026-10-01'")
    approved = dept(oct_, ["BOTTLED"])
    assert approved["valuation"]["basis"] == "APPROVED_RUN" and approved["valuation"]["rate_run_id"] == 171 and approved["statement_total"] == 51
    assert all(r["rate_basis"] == "APPROVED_RUN:171" for r in approved["rows"])
    psql("bank_http_fixture", "-c", "UPDATE costing.v_costing_period_run_status SET approved_run_id=NULL WHERE period_start='2026-10-01'")
    # September: WIP exists only from a capture and is an estimate, never an evidenced total.
    sep = dept(dict(p_kind="wip", p_end="2026-09-30"), ["WIP", "FG_BULK"])
    assert sep["stage_status"]["WIP"]["value_basis"] == "STANDARD_COST_ESTIMATE" and sep["stage_status"]["WIP"]["complete"] is False
    assert sep["stage_status"]["FG_BULK"]["status"] == "NOT_ESTABLISHED" and sep["statement_total"] is None and sep["totals_complete"] is False
    row = next(r for r in sep["rows"] if r["row_key"] == "WIP:22:A")
    assert row["value_exact"] is None and row["estimated_value"] == 25 and row["value_basis"] == "STANDARD_COST_ESTIMATE"
    assert "not an evidenced inventory value" in sep["valuation"]["footer"]
    # No evidence for any selected stage keeps the legacy answer; permissions are unchanged.
    request("report_document", dict(p_kind="wip", p_end="2026-08-31", p_stages=["WIP"]), expected=500)
    for who in [None, 2, 3]:
        request("report_document", dict(oct_, p_stages=["BOTTLED"]), who, 403 if who else 401)
    request("report_document", dict(oct_, p_stages=["UNKNOWN"]), expected=400, error_code="22023")
    request("report_document", dict(oct_, p_stages=[]), expected=400, error_code="22023")
    # The approved November bank close is untouched by the departmental path.
    assert request("report_document", dict(p_kind="wip", p_end="2026-11-30", p_stages=["FG_BULK"]))["sections"]["wip"]["data"]["bank_total"] == 15
    print("DEPARTMENTAL_SIGNED_HTTP_ACCEPTANCE: seven combinations, draft and approved rates, unavailable and incomplete stages, permissions passed")
    print("BANK_TRIAL_SIGNED_HTTP_ACCEPTANCE: no bank total, stage filters and issuer denials passed")
    print("BANK_SIGNED_HTTP_ACCEPTANCE: seven selections, default, invalid inputs, issuer isolation and queue coverage passed")

    # Candidate itself, not just its preimage, must pass signed HTTP on the disposable clone.
    psql("bank_http_fixture", "-f", "../../supabase/migrations/20261220054202_ei_periodic_final_departmental_hardening.sql")
    psql("bank_http_fixture", "-f", "../../supabase/migrations/20261220090000_ei_periodic_reporting_641d_report_period_unmapped.sql")
    before = dept(oct_, ["FG_BULK", "BOTTLED"])
    before_cov = sec("monthly", "2026-11-30", "sales_coverage")["data"]
    psql("bank_http_fixture", "-c", """CREATE SCHEMA IF NOT EXISTS cron;
      CREATE TABLE IF NOT EXISTS cron.job(jobid bigint,jobname text,active boolean);
      CREATE TABLE IF NOT EXISTS cron.job_run_details(runid bigint,jobid bigint,status text,start_time timestamptz,end_time timestamptz);
      INSERT INTO cron.job VALUES(81,'ei_material_readiness_refresh',true),(82,'ei_material_readiness_tick',true);
      INSERT INTO cron.job_run_details VALUES(1,81,'succeeded',now(),now()),(2,82,'succeeded',now(),now());
      UPDATE app_private.material_readiness_control SET last_success_at=now(),last_attempt_outcome='SUCCESS';
      DO $role$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF; END $role$;""")
    psql("bank_http_fixture", "-f", "prepared/final-operational-641-candidate.sql", "-f", "prepared/final-report-performance-641-candidate.sql")
    after = dept(oct_, ["FG_BULK", "BOTTLED"])
    assert after.pop("capture_cutoff_review") is None and before == after
    after_cov = sec("monthly", "2026-11-30", "sales_coverage")["data"]
    assert before_cov == after_cov and after_cov["raw_unmapped"] == after_cov["report_period_raw_unmapped"]
    for kind, day in [("daily","2026-12-14"),("weekly","2026-12-13"),("monthly","2026-11-30")]:
        latest = request("report_document", dict(p_kind=kind,p_end=day))
        assert latest["sections"]["material_shortages"]["data"]["independent_material_evidence"]["freshness"]["operational_health"]["tick_ok"]
        request("report_document", dict(p_kind=kind,p_end=day), 2, 403)
    for stages in combos:
        if stages == ["WIP"]:
            request("report_document", dict(oct_, p_stages=stages), expected=500)
        else:
            dept(oct_, stages)
    # Legacy synthetic September raw fixture predates #657 checksum; it must refuse until the disposable fixture is made valid.
    request("report_document",dict(p_kind="wip",p_end="2026-09-30",p_stages=["WIP"]),expected=500)
    psql("bank_http_fixture", "-c", """UPDATE periodic_private.wip_close SET
       source_revision='CAPTURE:'||encode(sha256(convert_to((bank_meta->'raw_capture')::text,'UTF8')),'hex'),
       bank_meta=bank_meta||jsonb_build_object('raw_capture_sha256',encode(sha256(convert_to((bank_meta->'raw_capture')::text,'UTF8')),'hex'))
       WHERE period_end='2026-09-30'""")
    assert dept(dict(p_kind="wip",p_end="2026-09-30"),["WIP"])["statement_total"] is None
    print("FINAL_OPERATIONAL_CANDIDATE_SIGNED_HTTP_PASS")
    # ---- Final server correction #641: historical WIP lower bound and stage positions through signed HTTP ----
    psql("bank_http_fixture", "-c", """ALTER TABLE public.daily_work_log
      ADD COLUMN IF NOT EXISTS item text, ADD COLUMN IF NOT EXISTS created_at timestamp, ADD COLUMN IF NOT EXISTS status text,
      ADD COLUMN IF NOT EXISTS activity text, ADD COLUMN IF NOT EXISTS started_on date, ADD COLUMN IF NOT EXISTS completed_on date,
      ADD COLUMN IF NOT EXISTS batch_size numeric, ADD COLUMN IF NOT EXISTS batch_uom text""")
    psql("bank_http_fixture", "-c", """CREATE SCHEMA IF NOT EXISTS costing;
      CREATE TABLE IF NOT EXISTS public.mrp_rm_issue_lines(product_id bigint,batch_number text,rm_stock_item_id bigint,allocation_status text);
      ALTER TABLE public.mrp_rm_issue_lines ADD COLUMN IF NOT EXISTS id bigint, ADD COLUMN IF NOT EXISTS rm_uom_id bigint, ADD COLUMN IF NOT EXISTS qty_issued numeric,
        ADD COLUMN IF NOT EXISTS issue_date date, ADD COLUMN IF NOT EXISTS created_at timestamptz;
      CREATE TABLE IF NOT EXISTS costing.product_rm_material_cost_line_snapshot(refresh_run_id bigint);
      ALTER TABLE costing.product_rm_material_cost_line_snapshot ADD COLUMN IF NOT EXISTS consume_stock_item_id bigint, ADD COLUMN IF NOT EXISTS selected_uom_id bigint,
        ADD COLUMN IF NOT EXISTS period_start date, ADD COLUMN IF NOT EXISTS rate_resolution_status text, ADD COLUMN IF NOT EXISTS selected_rate numeric""")
    psql("bank_http_fixture", "-f", "../../supabase/migrations/20261220120500_ei_periodic_final_server_641.sql")
    psql("bank_http_fixture", "-c", """INSERT INTO public.products(id,item) VALUES(9001,'Fx Open');
      INSERT INTO public.daily_work_log(id,item,batch_number,log_date,started_on,status,activity,created_at,batch_size,batch_uom)
        VALUES(9101,'Fx Open','0150','2026-10-20','2026-10-20','Doing','Pulverization','2026-10-20 05:00',100,'Kg')""")
    partial = request("report_document", dict(oct_, p_stages=["WIP"]))["sections"]["wip"]["data"]
    pw = partial["stage_status"]["WIP"]
    assert pw["status"] == "AVAILABLE" and pw["position_availability"] == "PARTIAL" and pw["detail_row_count"] == 1 and pw["complete"] is False
    assert partial["statement_total"] is None and partial["totals_complete"] is False and partial["valuation_totals"]["wip_estimate_included"] is False
    prow = partial["rows"][0]
    assert prow["stage"] == "WIP" and prow["batch_number"] == "0150" and prow["quantity"] is None and prow["value_exact"] is None and prow["rate"] is None
    assert prow["valuation_class"] == "UNAVAILABLE" and prow["position_basis"] == "RECONSTRUCTED" and prow["row_key"] == "WIP:9001:0150"
    assert partial["historical_wip_evidence"]["position"] == "LOWER_BOUND_ONLY"
    # Currently deployed client contract: stage status is AVAILABLE or NOT_ESTABLISHED only; an AVAILABLE stage that is not complete has no stage total
    assert all(v["status"] in ("AVAILABLE", "NOT_ESTABLISHED") for v in partial["stage_status"].values()) and partial["stage_totals"]["WIP"] is None
    assert prow["incurred_material"]["state"] == "NO_ISSUE_EVIDENCE" and prow["incurred_material"]["value"] is None
    for stages in combos:
        data = request("report_document", dict(oct_, p_stages=stages))["sections"]["wip"]["data"]
        assert data["selected_stages"] == stages and all(r["stage"] in stages and r["position_basis"] for r in data["rows"])
        assert len({r["row_key"] for r in data["rows"]}) == len(data["rows"])
        for s_ in stages:
            assert data["stage_status"][s_]["detail_row_count"] == sum(1 for r in data["rows"] if r["stage"] == s_)
        assert data["valuation_totals"]["detail_row_count"] == len(data["rows"])
        assert data["statement_total"] is None or "WIP" not in stages
    for who in [None, 2, 3]:
        request("report_document", dict(oct_, p_stages=["WIP"]), who, 403 if who else 401)
    psql("bank_http_fixture", "-f", "../../supabase/migrations/20261220150000_ei_periodic_final_server_641_material_priority.sql")
    psql("bank_http_fixture", "-f", "../../supabase/migrations/20261220160000_ei_periodic_final_server_641_requirement_exceptions_fix.sql")
    mdoc = request("report_document", month)["sections"]
    mp = mdoc["material_shortages"]["data"]["material_priority_v1"]
    assert mp["contract"] == "MATERIAL_PRIORITY_V1" and mp["physical_shortage_verified"] is False and {k["kind"] for k in mp["kinds"]} == {"RM", "PM"}
    assert all(k["double_counting"] is False for k in mp["kinds"]) and len(mp["unsupported_distinctions"]) == 1 and mp["requirement_exceptions"]["contract"] == "REQUIREMENT_EXCEPTIONS_V1"
    for section_key in ("production_summary", "production_previous", "manufacturing", "filling_packing", "production_exceptions"):  # not "key": that is the JWT signing secret
        assert mdoc[section_key]["data"]["activity_state"] in ("OBSERVED", "ESTABLISHED_ZERO", "UNAVAILABLE"), section_key
    assert "activity_state" not in mdoc["pipeline"]["data"]
    print("FINAL_SERVER_641_MATERIAL_PRIORITY_SIGNED_HTTP_PASS")
    print("FINAL_SERVER_641_SIGNED_HTTP_PASS")

    # ---- Final safety and inline WIP issued material (#641): the new migration is applied to the same signed-HTTP clone ----
    psql("bank_http_fixture", "-c", """CREATE TABLE IF NOT EXISTS public.bmr_details(id integer PRIMARY KEY, item text, bn text, batch_size numeric, uom text, created_at timestamp, product_id bigint, lifecycle_status text);
      CREATE TABLE IF NOT EXISTS public.bmr_administrative_corrections(id bigint PRIMARY KEY, operation_type text, status text, product_id bigint, old_bmr_id integer, new_bmr_id integer,
        old_bmr_batch_size numeric, new_bmr_batch_size numeric, executed_at timestamptz);
      ALTER TABLE public.mrp_rm_issue_lines ADD COLUMN IF NOT EXISTS updated_at timestamptz""")
    before_safety = {tuple(c): dept(oct_, c) for c in combos if "WIP" not in c}
    psql("bank_http_fixture", "-f", "../../supabase/migrations/20261221061721_ei_periodic_final_safety_wip_641.sql")
    psql("bank_http_fixture", "-c", """UPDATE public.products SET uom_base='Kg' WHERE id=9001;
      INSERT INTO public.bmr_details VALUES(7001,'Fx Open','0150',100,'Kg','2026-10-01 05:00',9001,'ACTIVE');
      INSERT INTO app_private.ei_production_bmr_identity VALUES(9001,'0150',7001,1);
      INSERT INTO costing.product_rm_material_cost_line_snapshot(refresh_run_id,period_start,consume_stock_item_id,selected_rate,selected_uom_id,rate_resolution_status)
        VALUES(171,'2026-10-01',7001,10,1,'RESOLVED');
      INSERT INTO public.mrp_rm_issue_lines(id,product_id,batch_number,rm_stock_item_id,rm_uom_id,qty_issued,issue_date,created_at)
        VALUES(9501,9001,'0150',7001,1,3,'2026-10-22','2026-10-22 06:00+00')""")
    for stages in combos:  # every selection keeps its previous contract; WIP-only keeps the legacy partial answer
        data = request("report_document", dict(oct_, p_stages=stages))["sections"]["wip"]["data"]
        assert data["selected_stages"] == stages and all(r["stage"] in stages for r in data["rows"])
        if "WIP" not in stages:
            after = dept(oct_, stages)
            assert after == before_safety[tuple(stages)], stages
    wrow = request("report_document", dict(oct_, p_stages=["WIP"]))["sections"]["wip"]["data"]["rows"][0]
    inc = wrow["incurred_material"]
    assert wrow["quantity"] is None and wrow["rate"] is None and wrow["value_exact"] is None and wrow["valuation_class"] == "UNAVAILABLE"
    assert inc["state"] == "VALUED_LOWER_BOUND" and inc["value"] == 30 and inc["in_statement_totals"] is False, inc
    assert inc["batch_quantity"] == 100 and inc["batch_uom"] == "Kg" and inc["quantity_basis"] == "BMR_BATCH_SIZE" and inc["quantity_reason"] is None
    assert inc["rate_per_batch_unit"] == 0.3 and inc["rate_unit_basis"] == "ISSUED_RM_COST_PER_BMR_UNIT" and inc["unvalued_reason"] is None
    assert inc["unvalued_lines_by_reason"] == {"quantity_not_positive": 0, "edited_after_cutoff_unverifiable": 0, "no_resolved_rate": 0, "issue_unit_differs_from_rate_unit": 0}
    summary = request("report_document", dict(oct_, p_stages=["WIP"]))["sections"]["wip"]["data"]["historical_wip_evidence"]["incurred_material_summary"]
    assert summary["batch_quantity_established"] == 1 and summary["lower_bound_amount_fully_valued"] == 30 and summary["fully_valued"] == 1
    for who in [None, 2, 3]:
        request("report_document", dict(oct_, p_stages=["WIP"]), who, 403 if who else 401)
    print("FINAL_SAFETY_WIP_641_SIGNED_HTTP_PASS")
    conc_env = dict(os.environ, CONC_BASE=base, CONC_KEY=key, CONC_DB="bank_http_fixture")
    subprocess.run([sys.executable, "final-safety-wip-641-concurrency.py"], env=conc_env, check=True, timeout=300)
finally:
    if bank_process is not None:
        bank_process.terminate()
        bank_process.wait(timeout=10)
    psql("postgres", "-c", "DROP DATABASE bank_http_fixture")
