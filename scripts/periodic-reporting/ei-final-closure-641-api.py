"""Loopback signed-HTTP (PostgREST) test of the EI final-closure candidate on a disposable, already-seeded fixture database.
Real JWT signature verification with an ephemeral key; anon / authorised / unauthorised principals; no production access."""
import base64, hashlib, hmac, json, os, secrets, subprocess, sys, time, urllib.error, urllib.request

key = secrets.token_hex(32)
base = "http://127.0.0.1:31641"
env = dict(os.environ, PGRST_SERVER_HOST="127.0.0.1", PGRST_SERVER_PORT="31641", PGRST_DB_ANON_ROLE="anon",
           PGRST_JWT_SECRET=key, PGRST_DB_SCHEMAS="public")
EDITOR = "00000000-0000-0000-0000-0000000000f1"   # holds edit rights in the fixture permission model
OUTSIDER = "00000000-0000-0000-0000-0000000000f2"  # authenticated but no module rights


def b64(data): return base64.urlsafe_b64encode(data).rstrip(b"=")


def call(name, body, sub=None, expect=200, code=None):
    headers = {"Content-Type": "application/json"}
    if sub:
        claims = {"role": "authenticated", "sub": sub, "exp": int(time.time()) + 90}
        data = b64(b'{"alg":"HS256","typ":"JWT"}') + b"." + b64(json.dumps(claims).encode())
        headers["Authorization"] = "Bearer " + (data + b"." + b64(hmac.new(key.encode(), data, hashlib.sha256).digest())).decode()
    req = urllib.request.Request(base + "/rpc/" + name, json.dumps(body).encode(), headers)
    try:
        resp = urllib.request.urlopen(req, timeout=40)
    except urllib.error.HTTPError as exc:
        resp = exc
    with resp:
        out = json.load(resp)
        assert resp.status == expect, (name, sub, resp.status, out)
        if code: assert out.get("code") == code, (name, out)
        return out


legacy = dict(p_item="Http Legacy Product", p_sub_group_id=1, p_malayalam_name=None, p_status="Active", p_uom_base=None, p_conversion_to_base=None,
              p_is_seasonal=False, p_is_llt=False, p_manufacture_lead_time_months=None, p_season_profile_id=None, p_is_pto=False,
              p_reason="http legacy compatibility")
proc = subprocess.Popen([sys.argv[1]], env=env)
try:
    for _ in range(100):
        try:
            with urllib.request.urlopen(base + "/", timeout=1): break
        except urllib.error.URLError: time.sleep(.1)
    else: raise RuntimeError("PostgREST did not start")
    # --- stock query contract over HTTP -----------------------------------------------------------------------------------------
    call("stock_checker_query", {"p_filters": {}}, None, 401, "42501")                       # anon denied
    q = call("stock_checker_query", {"p_filters": {"traded": "only"}, "p_page": 1, "p_page_size": 4}, EDITOR)
    assert q["count"] == 10 and len(q["rows"]) == 4 and abs(q["totals"]["value_overall"] - 258158.80) < 0.005, q["totals"]
    assert abs(q["totals"]["value_traded"] - 258158.80) < 0.005 and all(r["is_traded_product"] and r["sku_is_active"] is False for r in q["rows"])
    last = call("stock_checker_query", {"p_filters": {"traded": "only"}, "p_page": 3, "p_page_size": 4}, EDITOR)
    assert len(last["rows"]) == 2 and last["totals"] == q["totals"]
    allq = call("stock_checker_query", {"p_filters": {}, "p_page_size": 500}, EDITOR)
    assert allq["count"] == 11 and set(q["totals"]) >= {"value_ik", "value_kkd", "value_ok", "value_overall", "value_traded", "value_manufactured"}
    assert call("stock_checker_query", {"p_filters": {"traded": "exclude"}}, EDITOR)["count"] == 1
    call("stock_checker_query", {"p_filters": {"traded": "bogus"}}, EDITOR, 400)
    # --- legacy named create / update (13/14-arg callers) and the new flag ----------------------------------------------------------
    old = call("rpc_create_product", legacy, EDITOR)[0]
    assert old["is_traded_product"] is False
    call("rpc_create_product", dict(legacy, p_item="Http Unauthorised"), OUTSIDER, 403, "42501")
    call("rpc_create_product", dict(legacy, p_item="Http Traded No Approval", p_is_traded_product=True), EDITOR, 400)
    new = call("rpc_create_product", dict(legacy, p_item="Http Traded Product", p_is_traded_product=True, p_approval_reference="OWNER-HTTP-1"), EDITOR)[0]
    assert new["is_traded_product"] is True
    upd = dict(p_product_id=new["product_id"], p_item="Http Traded Product", p_sub_group_id=1, p_malayalam_name=None, p_status="Active", p_uom_base=None,
               p_conversion_to_base=None, p_is_seasonal=False, p_is_llt=False, p_manufacture_lead_time_months=None, p_season_profile_id=None, p_is_pto=False, p_reason="http keep flag")
    assert call("rpc_update_product", upd, EDITOR)[0]["is_traded_product"] is True                      # omitted flag preserves
    call("rpc_update_product", dict(upd, p_is_traded_product=False), EDITOR, 400)                      # flag change needs an approval reference
    call("rpc_update_product", upd, OUTSIDER, 403, "42501")
    print("EI_FINAL_CLOSURE_641_SIGNED_HTTP_PASS")
finally:
    proc.terminate(); proc.wait(timeout=10)
