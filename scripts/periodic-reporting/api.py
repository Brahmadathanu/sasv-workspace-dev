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

    trial = request("manufacturing_trial", {"p_stages":["FG_BULK","BOTTLED"]})
    assert trial["bank_issue_allowed"] is False and trial["bank_total"] is None
    assert trial["selected_stages"] == ["FG_BULK","BOTTLED"] and len(trial["rows"]) == 2
    assert len(request("manufacturing_trial", {})["rows"]) == 3
    request("manufacturing_trial", {"p_stages":[]}, expected=400, error_code="22023")
    for who in [None, 2, 3]:
        request("manufacturing_trial", {"p_stages":["WIP"]}, who, 403 if who else 401)
    print("BANK_TRIAL_SIGNED_HTTP_ACCEPTANCE: no bank total, stage filters and issuer denials passed")
    print("BANK_SIGNED_HTTP_ACCEPTANCE: seven selections, default, invalid inputs, issuer isolation and queue coverage passed")
finally:
    if bank_process is not None:
        bank_process.terminate()
        bank_process.wait(timeout=10)
    psql("postgres", "-c", "DROP DATABASE bank_http_fixture")
