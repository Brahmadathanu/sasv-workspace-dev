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


def request(body, identity, expected):
    headers = {"Content-Type": "application/json"}
    if identity:
        claims = {"role": "service_role" if identity == "job" else "authenticated",
                  "exp": int(time.time()) + 90}
        if identity != "job":
            claims["sub"] = f"00000000-0000-0000-0000-{identity:012d}"
        data = encode(b'{"alg":"HS256","typ":"JWT"}') + b"." + encode(json.dumps(claims).encode())
        signature = encode(hmac.new(key.encode(), data, hashlib.sha256).digest())
        headers["Authorization"] = "Bearer " + (data + b"." + signature).decode()
    req = urllib.request.Request(base + "/rpc/calc_fill_plan", json.dumps(body).encode(), headers)
    try:
        response = urllib.request.urlopen(req, timeout=10)
    except urllib.error.HTTPError as exc:
        response = exc
    with response:
        result = json.load(response)
        assert response.status == expected, (identity, response.status, result)
        if expected != 200:
            assert result["code"] == "42501", result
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
    args = dict(p_product_id=247, p_bulk_base_qty="240")
    legacy = dict(args, p_allow_overshoot=False, p_debug=False)
    structured = dict(args, p_urgent=[], p_excluded=[])
    for user in (None, 1, 2, 4):
        for payload in (legacy, structured):
            request(payload, user, 403 if user else 401)
    reference = None
    for user in (3, 5, "job"):
        result = request(structured, user, 200)
        del result["calculated_at"]
        assert result["used_bulk"] == 239.967 and result["rows"][0]["effective"] == 224
        assert reference is None or reference == result
        reference = result
        assert sum(x["units_to_fill"] for x in request(legacy, user, 200)) == 334
    assert len(request(dict(legacy, p_debug=True), 3, 200)) == 8
    assert request(args, 3, 200) == request(legacy, 3, 200)
    print("17 PostgREST calls passed")
finally:
    process.terminate()
    process.wait(timeout=10)
