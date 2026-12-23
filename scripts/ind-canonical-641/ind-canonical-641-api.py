"""Loopback signed-HTTP (PostgREST) test of the IND canonical publishers on a disposable fixture database that already carries the migration.
Real JWT signature verification with an ephemeral key.  Principals: anon, authenticated, service_role.  No production access."""
import base64, datetime, hashlib, hmac, json, os, secrets, subprocess, sys, time, urllib.error, urllib.request, uuid

key = secrets.token_hex(32)
PORT = os.environ.get("IND_API_PORT", "31642")
base = f"http://127.0.0.1:{PORT}"
env = dict(os.environ, PGRST_SERVER_HOST="127.0.0.1", PGRST_SERVER_PORT=PORT, PGRST_DB_ANON_ROLE="anon", PGRST_JWT_SECRET=key, PGRST_DB_SCHEMAS="public")
SUB = "00000000-0000-0000-0000-0000000000a1"
GROUP_IND, GROUP_FUEL = "INDIRECT MATERIALS AND UTILITIES", "FUEL"


def b64(data): return base64.urlsafe_b64encode(data).rstrip(b"=")


def token(role):
    claims = {"role": role, "exp": int(time.time()) + 90}
    if role == "authenticated": claims["sub"] = SUB
    data = b64(b'{"alg":"HS256","typ":"JWT"}') + b"." + b64(json.dumps(claims).encode())
    return (data + b"." + b64(hmac.new(key.encode(), data, hashlib.sha256).digest())).decode()


def http(method, path, body=None, role=None, expect=200, code=None, frag=None):
    headers = {"Content-Type": "application/json"}
    if role: headers["Authorization"] = "Bearer " + token(role)
    req = urllib.request.Request(base + path, json.dumps(body).encode() if body is not None else None, headers, method=method)
    try:
        resp = urllib.request.urlopen(req, timeout=40)
    except urllib.error.HTTPError as exc:
        resp = exc
    with resp:
        raw = resp.read()
        out = json.loads(raw) if raw else None
        assert resp.status in ((expect,) if isinstance(expect, int) else expect), (method, path, role, resp.status, out)
        if code: assert isinstance(out, dict) and out.get("code") == code, (method, path, role, out)
        if frag: assert frag in json.dumps(out), (method, path, role, frag, out)
        return out


def fy_company(d):
    y = d.year if d.month >= 4 else d.year - 1
    return f"SASV {y}-{y + 1}"


def stock_run(group, d, n, tag):
    run = str(uuid.uuid4())
    return {"run_id": run, "source_group": group, "as_of_date": d.isoformat(), "source_hash": hashlib.sha256(tag.encode()).hexdigest(), "company": fy_company(d),
            "source_key": f"raw/{d}/ind-stock/{'IND' if group == GROUP_IND else 'FUEL'}/{run}.xml.gz", "row_count": n, "source_bytes": 321,
            "request_template": "ind_stock_and_rate_request.xml", "agent_version": "v5.14-ind641", "summary": {}}


def srow(name, qty, state="REPORTED", rate=None, uom="Kg"):
    return {"tally_item_name": name, "qty_value": qty, "qty_state": state, "rate_value": rate, "uom_text": uom}


def monthly_run(item, d_from, d_to, n, tag):
    run = str(uuid.uuid4())
    return {"run_id": run, "source_group": GROUP_IND, "item_name": item, "period_from": d_from, "period_to": d_to, "source_hash": hashlib.sha256(tag.encode()).hexdigest(),
            "company": fy_company(datetime.date.fromisoformat(d_from)), "source_key": f"raw/ind-monthly/{d_from.replace('-', '')}_{d_to.replace('-', '')}/{run}.xml.gz",
            "row_count": n, "source_bytes": 99, "request_template": "item_monthly_summary_request.xml", "agent_version": "v5.14-ind641", "summary": {}}


def mrow(month, out, state, inq=None, uom="Kg"):
    return {"month_start_date": month, "in_qty_value": inq, "out_qty_value": out, "qty_state": state, "uom_text": uom}


def main(postgrest):
    d = datetime.date.today() - datetime.timedelta(days=9)
    proc = subprocess.Popen([postgrest], env=env)
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(base + "/", timeout=1): break
            except urllib.error.URLError: time.sleep(.1)
        else: raise RuntimeError("PostgREST did not start")
        run = stock_run(GROUP_IND, d, 3, "http-stock-1")
        rows = [srow("Http Zero", 0, rate=5), srow("Http Missing Qty", None, "NOT_REPORTED", None), srow("Http Negative", -3)]
        # -- only the service role may publish ----------------------------------------------------------------------------------------
        http("POST", "/rpc/ind_publish_stock_snapshot_v1", {"p_run": run, "p_rows": rows}, None, 401, "42501")
        http("POST", "/rpc/ind_publish_stock_snapshot_v1", {"p_run": run, "p_rows": rows}, "authenticated", 403, "42501")
        http("POST", "/rpc/ind_publish_monthly_consumption_v1", {"p_run": monthly_run("Http Item", "2025-12-01", "2025-12-31", 1, "x"), "p_rows": []}, "authenticated", 403, "42501")
        http("POST", "/rpc/ind_publish_monthly_consumption_v1", {"p_run": monthly_run("Http Item", "2025-12-01", "2025-12-31", 1, "x"), "p_rows": []}, None, 401, "42501")
        assert http("GET", "/tally_ind_stock_snapshot?run_id=eq." + run["run_id"], None, "service_role") == []   # the denied calls wrote nothing
        # -- governed publication through service_role --------------------------------------------------------------------------------
        res = http("POST", "/rpc/ind_publish_stock_snapshot_v1", {"p_run": run, "p_rows": rows}, "service_role")
        assert res["status"] == "PUBLISHED" and res["rows"] == 3, res
        again = http("POST", "/rpc/ind_publish_stock_snapshot_v1", {"p_run": run, "p_rows": rows}, "service_role")
        assert again["status"] == "ALREADY_PUBLISHED", again
        got = {r["tally_item_name"]: r for r in http("GET", "/tally_ind_stock_snapshot?run_id=eq." + run["run_id"], None, "service_role")}
        assert float(got["Http Zero"]["qty_value"]) == 0 and got["Http Zero"]["qty_state"] == "REPORTED", got
        assert got["Http Missing Qty"]["qty_value"] is None and got["Http Missing Qty"]["qty_state"] == "NOT_REPORTED", got   # unknown is not zero
        assert float(got["Http Negative"]["qty_value"]) == -3
        # a hash conflict / invalid content is refused with nothing written
        bad = stock_run(GROUP_IND, d, 1, "http-stock-bad"); bad["run_id"] = run["run_id"]
        http("POST", "/rpc/ind_publish_stock_snapshot_v1", {"p_run": bad, "p_rows": [srow("Other", 1)]}, "service_role", 409, "23505", "IND_PUBLISH_RUN_CONFLICT")
        http("POST", "/rpc/ind_publish_stock_snapshot_v1", {"p_run": stock_run(GROUP_IND, d, 2, "http-stock-bad2"), "p_rows": [srow("Only One", 1)]}, "service_role", (400, 409, 422))
        http("POST", "/rpc/ind_publish_stock_snapshot_v1", {"p_run": stock_run(GROUP_IND, d, 1, "http-stock-bad3"), "p_rows": [srow("Dup", None, "REPORTED")]}, "service_role", (400, 409, 422))
        fuel = stock_run(GROUP_FUEL, d, 1, "http-fuel-1")
        assert http("POST", "/rpc/ind_publish_stock_snapshot_v1", {"p_run": fuel, "p_rows": [srow("Http Diesel", 450, uom="Ltr")]}, "service_role")["status"] == "PUBLISHED"
        ind_after = http("GET", f"/tally_ind_stock_snapshot?as_of_date=eq.{d}&source_group=eq.{GROUP_IND.replace(" ", "%20")}&select=tally_item_name", None, "service_role")
        assert len(ind_after) == 3, ind_after                                                                          # publishing FUEL left IND alone
        # -- monthly: unreported is NOT_REPORTED (never zero); a printed zero is a zero ----------------------------------------------------
        mr = monthly_run("Http Item", "2025-12-01", "2026-01-31", 2, "http-month-1")
        res = http("POST", "/rpc/ind_publish_monthly_consumption_v1", {"p_run": mr, "p_rows": [mrow("2025-12-01", 0, "REPORTED"), mrow("2026-01-01", None, "NOT_REPORTED")]}, "service_role")
        assert res["status"] == "PUBLISHED", res
        months = {r["month_start_date"]: r for r in http("GET", "/tally_ind_monthly_consumption?tally_item_name=eq.Http%20Item", None, "service_role")}
        assert float(months["2025-12-01"]["out_qty_value"]) == 0 and months["2025-12-01"]["observation_state"] == "OBSERVED", months
        assert months["2026-01-01"]["out_qty_value"] is None and months["2026-01-01"]["observation_state"] == "NOT_REPORTED", months
        http("POST", "/rpc/ind_publish_monthly_consumption_v1", {"p_run": monthly_run("Http Item", "2025-12-01", "2025-12-31", 1, "http-month-2"),
             "p_rows": [mrow("2025-12-01", None, "NOT_REPORTED")]}, "service_role", (400, 409, 422), frag="IND_PUBLISH_OBSERVATION_REGRESSION")   # observed evidence is never downgraded
        http("POST", "/rpc/ind_publish_monthly_consumption_v1", {"p_run": monthly_run("Http Item", "2025-12-01", "2025-12-31", 1, "http-month-3"),
             "p_rows": [mrow("2025-12-01", None, "REPORTED")]}, "service_role", (400, 409, 422), frag="IND_PUBLISH_QTY_STATE")
        # -- no direct write path for any API role (a custom setting cannot be sent over HTTP; the database tests spoof it) ------------------------
        row = {"as_of_date": str(d), "tally_item_name": "Direct", "qty_value": 1, "source_group": GROUP_FUEL}
        for role in ("service_role", "authenticated"):
            http("POST", "/tally_ind_stock_snapshot", row, role, 403, "42501")
            http("PATCH", "/tally_ind_stock_snapshot?tally_item_name=eq.Http%20Zero", {"qty_value": 99}, role, 403, "42501")
            http("DELETE", "/tally_ind_stock_snapshot?tally_item_name=eq.Http%20Zero", None, role, 403, "42501")
            http("POST", "/tally_ind_monthly_consumption", {"fy_start_date": "2025-04-01", "month_start_date": "2025-04-01", "tally_item_name": "Direct", "source_group": GROUP_IND}, role, 403, "42501")
            http("DELETE", "/tally_ind_monthly_consumption?tally_item_name=eq.Http%20Item", None, role, 403, "42501")
        http("POST", "/tally_ind_stock_snapshot", row, None, 401, "42501")
        assert float(http("GET", "/tally_ind_stock_snapshot?tally_item_name=eq.Http%20Zero&select=qty_value", None, "service_role")[0]["qty_value"]) == 0
        assert len(http("GET", "/tally_ind_stock_snapshot?tally_item_name=eq.Http%20Zero&select=qty_value", None, "authenticated")) >= 0   # reads stay available
        print("IND_CANONICAL_641_SIGNED_HTTP_PASS")
    finally:
        proc.terminate(); proc.wait(timeout=10)


if __name__ == "__main__":
    main(sys.argv[1])
