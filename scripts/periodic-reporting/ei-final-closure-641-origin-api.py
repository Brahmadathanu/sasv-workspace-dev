"""Loopback signed-HTTP (PostgREST) test of the Stock Checker / Fill Planner origin-split correction on a disposable fixture database.
Real JWT signature verification with an ephemeral key; anon / authenticated principals with each combination of the two module rights / service_role job."""
import base64, hashlib, hmac, json, os, secrets, subprocess, sys, time, urllib.error, urllib.request

key = secrets.token_hex(32)
base = "http://127.0.0.1:31642"
env = dict(os.environ, PGRST_SERVER_HOST="127.0.0.1", PGRST_SERVER_PORT="31642", PGRST_DB_ANON_ROLE="anon", PGRST_JWT_SECRET=key, PGRST_DB_SCHEMAS="public")
U = {k: "00000000-0000-0000-0000-0000000000a" + k for k in "1234567"}
TRADED = [2000, 2001]


def b64(data): return base64.urlsafe_b64encode(data).rstrip(b"=")


def token(sub, role="authenticated"):
    claims = {"role": role, "exp": int(time.time()) + 90}
    if sub: claims["sub"] = sub
    data = b64(b'{"alg":"HS256","typ":"JWT"}') + b"." + b64(json.dumps(claims).encode())
    return (data + b"." + b64(hmac.new(key.encode(), data, hashlib.sha256).digest())).decode()


def call(method, path, body=None, tok=None, expect=200):
    headers = {"Content-Type": "application/json"}
    if tok: headers["Authorization"] = "Bearer " + tok
    req = urllib.request.Request(base + path, json.dumps(body).encode() if body is not None else None, headers, method=method)
    try:
        resp = urllib.request.urlopen(req, timeout=40)
    except urllib.error.HTTPError as exc:
        resp = exc
    with resp:
        out = json.load(resp)
        assert resp.status == expect, (method, path, resp.status, out)
        return out


def skus(tok):
    return [r["sku_id"] for r in call("GET", "/v_stock_checker?select=sku_id&order=sku_id", tok=tok)]


proc = subprocess.Popen([sys.argv[1]], env=env)
try:
    for _ in range(100):
        try:
            with urllib.request.urlopen(base + "/", timeout=1): break
        except urllib.error.URLError: time.sleep(.1)
    else: raise RuntimeError("PostgREST did not start")
    # --- the four permission combinations over genuine signed requests ------------------------------------------------------------------------
    assert skus(token(U["1"])) == [1000, 1003, 2000, 2001]          # stock-checker only
    assert skus(token(U["3"])) == [1000, 1003, 2000, 2001]          # stock-checker AND fill-planner (the defect case)
    assert skus(token(U["6"])) == [1000, 1003, 2000, 2001]          # + executive lens
    assert skus(token(U["2"])) == [1000, 1003]                      # fill-planner only: no traded stock
    assert skus(token(None, "service_role")) == [1000, 1003]        # reporting job: manufactured only
    assert skus(token(U["4"])) == [] and skus(token(U["5"])) == []  # no stock rights
    call("GET", "/v_stock_checker?select=sku_id", tok=None, expect=401)  # anon denied
    for u in ("1", "3"):
        q = call("POST", "/rpc/stock_checker_query", {"p_filters": {"traded": "only"}, "p_page": 1, "p_page_size": 1}, token(U[u]))
        assert q["count"] == 2 and len(q["rows"]) == 1 and q["totals"]["value_traded"] == 1700 and q["totals"]["value_manufactured"] == 0, q["totals"]
        allq = call("POST", "/rpc/stock_checker_query", {"p_filters": {}, "p_page_size": 500}, token(U[u]))
        assert allq["count"] == 4 and allq["totals"]["value_overall"] == 1910 and allq["totals"]["value_manufactured"] == 210, allq["totals"]
        assert sorted(r["sku_id"] for r in allq["rows"]) == [1000, 1003, 2000, 2001] and any(r["sku_is_active"] is False for r in allq["rows"])
    assert call("POST", "/rpc/stock_checker_query", {"p_filters": {}}, token(U["1"])) == call("POST", "/rpc/stock_checker_query", {"p_filters": {}}, token(U["3"]))
    call("POST", "/rpc/stock_checker_query", {"p_filters": {}}, None, 401)
    # --- Fill Planner: traded product refused, manufactured product served, others denied ----------------------------------------------------------
    ok = call("POST", "/rpc/calc_fill_plan", {"p_product_id": 100, "p_bulk_base_qty": 1000, "p_urgent": [], "p_excluded": []}, token(U["3"]))
    assert [r["sku_id"] for r in ok["rows"]] == [1000], ok
    bad = call("POST", "/rpc/calc_fill_plan", {"p_product_id": 200, "p_bulk_base_qty": 1000, "p_urgent": [], "p_excluded": []}, token(U["3"]), 400)
    assert bad["code"] == "22023", bad
    call("POST", "/rpc/calc_fill_plan", {"p_product_id": 100, "p_bulk_base_qty": 1000, "p_urgent": [], "p_excluded": []}, token(U["1"]), 403)
    call("POST", "/rpc/calc_fill_plan", {"p_product_id": 100, "p_bulk_base_qty": 1000, "p_urgent": [], "p_excluded": []}, token(U["4"]), 403)
    call("POST", "/rpc/calc_fill_plan", {"p_product_id": 100, "p_bulk_base_qty": 1000, "p_urgent": [], "p_excluded": []}, None, 401)
    # --- commercial finished-goods position: identical for every Finished Goods lens holder whatever modules they hold; none without the lens ----------
    for u in ("5", "6", "7"):
        mis = call("GET", "/v_mis_fg_inventory_position", tok=token(U[u]))
        assert len(mis) == 1 and mis[0]["fg_inventory_value_overall"] == 1910 and mis[0]["fg_stock_units_overall"] == 38 and "fg_inventory_value_traded" not in mis[0], mis
        tab = call("GET", "/v_mis_finished_goods_tab_summary", tok=token(U[u]))
        assert len(tab) == 1 and tab[0]["stock_value_overall"] == 1910 and "stock_value_traded" not in tab[0], tab
        # counts keep the manufactured stock register: unavailable (never a misleading zero) for the lens-only holder
        assert (mis[0]["fg_sku_count"] is None) == (u == "5") and (u == "5" or mis[0]["fg_sku_count"] == 2), mis
    assert call("GET", "/v_mis_fg_inventory_position", tok=token(None, "service_role"))[0]["fg_inventory_value_overall"] == 1910
    for u in ("1", "2", "3", "4"):
        assert call("GET", "/v_mis_fg_inventory_position", tok=token(U[u])) == [] and call("GET", "/v_mis_finished_goods_tab_summary", tok=token(U[u])) == []
    call("GET", "/v_mis_fg_inventory_position", tok=None, expect=401)
    # --- executive Finished Goods analytics / register / evidence ----------------------------------------------------------------------------------
    for u in ("5", "6", "7"):
        an = call("POST", "/rpc/get_mis_finished_goods_scope_analytics", {}, token(U[u]))
        sc = an["scope"]
        assert sc["skus"] == 4 and sc["skus_traded"] == 2 and sc["stock_value"]["overall"] == 1910 and sc["stock_value_by_origin"] == {"manufactured": 210, "traded": 1700}, sc
        ev = an["whole_business_stock_evidence"]
        assert ev["inactive_value"] == 55 and ev["traded_value"] == 1700 and ev["traded_rows"] == 4 and ev["raw_value"] == 1965, ev
        pg = call("POST", "/rpc/get_mis_finished_goods_sku_page", {"p_limit": 100}, token(U[u]))
        assert sorted(r["sku_id"] for r in pg) == [1000, 1003, 2000, 2001] and all(r["total_rows"] == 4 for r in pg), pg
    for u in ("1", "3"):
        call("POST", "/rpc/get_mis_finished_goods_scope_analytics", {}, token(U[u]), 403)
    call("POST", "/rpc/get_mis_finished_goods_scope_analytics", {}, None, 401)
    print("EI_FINAL_CLOSURE_641_ORIGIN_SIGNED_HTTP_PASS")
finally:
    proc.terminate()
    proc.wait(timeout=10)
