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
import urllib.request

key = secrets.token_hex(32)
base = "http://127.0.0.1:31573"
env = dict(os.environ, PGRST_SERVER_HOST="127.0.0.1", PGRST_SERVER_PORT="31573",
           PGRST_DB_ANON_ROLE="anon", PGRST_JWT_SECRET=key, PGRST_DB_SCHEMAS="public")


def encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def request(name, body, identity=1, expected=200):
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
            assert result["code"] == ("55000" if expected == 500 else "42501"), result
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
