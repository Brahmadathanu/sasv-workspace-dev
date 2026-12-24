"""Loopback signed-HTTP (PostgREST) test of the IND final correction (#641) on a disposable fixture database in which the REAL forward migration is APPLIED
(committed), then rolled back and re-applied through psql.  Real JWT signature verification with an ephemeral key.  Principals: anon, authenticated (an editor
of the procurement console and an outsider), service_role.  No production access.
usage: ind-final-641-api.py <postgrest-binary> <migration.sql> <rollback.sql>"""
import base64, datetime, hashlib, hmac, json, os, secrets, subprocess, sys, time, urllib.error, urllib.request

key = secrets.token_hex(32)
PORT = os.environ.get("IND_FINAL_API_PORT", "31643")
base = f"http://127.0.0.1:{PORT}"
DBNAME = os.environ["PGDATABASE"]
env = dict(os.environ, PGRST_SERVER_HOST="127.0.0.1", PGRST_SERVER_PORT=PORT, PGRST_DB_ANON_ROLE="anon", PGRST_JWT_SECRET=key, PGRST_DB_SCHEMAS="public")
EDITOR, OUTSIDER = "00000000-0000-0000-0000-0000000000f1", "00000000-0000-0000-0000-0000000000f2"


def b64(data): return base64.urlsafe_b64encode(data).rstrip(b"=")


def token(role, sub=None):
    claims = {"role": role, "exp": int(time.time()) + 90}
    if sub: claims["sub"] = sub
    data = b64(b'{"alg":"HS256","typ":"JWT"}') + b"." + b64(json.dumps(claims).encode())
    return (data + b"." + b64(hmac.new(key.encode(), data, hashlib.sha256).digest())).decode()


def http(method, path, body=None, who=None, expect=200, code=None, frag=None, headers=None):
    """who: None (anon, no token) | 'editor' | 'outsider' | 'service'"""
    h = {"Content-Type": "application/json", **(headers or {})}
    if who == "editor": h["Authorization"] = "Bearer " + token("authenticated", EDITOR)
    elif who == "outsider": h["Authorization"] = "Bearer " + token("authenticated", OUTSIDER)
    elif who == "service": h["Authorization"] = "Bearer " + token("service_role")
    req = urllib.request.Request(base + path, json.dumps(body).encode() if body is not None else None, h, method=method)
    try:
        resp = urllib.request.urlopen(req, timeout=60)
    except urllib.error.HTTPError as exc:
        resp = exc
    with resp:
        raw = resp.read()
        out = json.loads(raw) if raw else None
        assert resp.status in ((expect,) if isinstance(expect, int) else expect), (method, path, who, resp.status, out)
        if code: assert isinstance(out, dict) and out.get("code") == code, (method, path, who, out)
        if frag: assert frag in json.dumps(out), (method, path, who, frag, out)
        return out


def psql(*args):
    subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", *args], check=True, env=os.environ)


def serve():
    proc = subprocess.Popen([sys.executable, sys.argv[1]] if sys.argv[1].endswith('.py') else [sys.argv[1]], env=env)
    for _ in range(150):
        try:
            with urllib.request.urlopen(base + "/", timeout=1): return proc
        except urllib.error.URLError: time.sleep(.1)
    proc.kill(); raise RuntimeError("PostgREST did not start")


def stop(proc):
    proc.terminate(); proc.wait(timeout=10)


def month():
    t = datetime.date.today()
    return datetime.date(t.year, t.month, 1).isoformat()


def review(who, expect=200, **kw):
    m = month()
    body = {"p_start": m, "p_end": m, "p_class": 5, "p_rm_scope": "normal", "p_method": "hybrid", "p_compare_history": True}
    return http("POST", "/rpc/proc_pec_s5_review_plan", body, who, expect, **kw)


def rows(doc): return {r["stock_item_id"]: r for r in doc["rows"]}


def common(phase):
    # ---- anonymous and unauthorised principals ------------------------------------------------------------------------------------------------------
    review(None, 401, code="42501")
    review("outsider", 403, code="42501")
    http("POST", "/rpc/proc_pec_s5_unified_plan", {"p_start": month(), "p_end": month(), "p_class": 5, "p_rm_scope": "normal", "p_method": "hybrid", "p_compare_history": True}, None, 401, code="42501")
    http("GET", "/v_stock_current_by_item", None, None, 401, code="42501")
    http("GET", "/inv_stock_item_alias", None, None, 401, code="42501")
    # ---- private objects are not part of the HTTP surface: the schema is not exposed and the functions are unknown -----------------------------------------
    for fn in ("ind_fy_close_readiness_v1", "ind_requirement_core_v1", "ind_history_months_v1", "ind_source_uom_v1", "inv_alias_lifecycle_guard_v1"):
        http("POST", "/rpc/" + fn, {}, "editor", 404, code="PGRST202")
        http("POST", "/rpc/" + fn, {}, "service", 404, code="PGRST202")
    http("GET", "/v_ind_item_month_evidence", None, "editor", 404, code="PGRST205")
    http("GET", "/v_ind_item_month_evidence", None, "editor", 406, code="PGRST106", headers={"Accept-Profile": "app_private"})
    http("POST", "/rpc/ind_fy_close_readiness_v1", {}, "editor", 406, code="PGRST106", headers={"Content-Profile": "app_private"})
    http("POST", "/rpc/ind_priority_v1", {"complete": True}, "editor", 406, code="PGRST106", headers={"Content-Profile": "periodic_private"})


def main():
    mig, rb = sys.argv[2], sys.argv[3]
    proc = serve()
    try:
        common("applied")
        # ---- PEC planner and review plan on the APPLIED migration ------------------------------------------------------------------------------------
        doc = review("editor")
        r = rows(doc)
        assert r[9201]["gate"] == "IND_DEMAND_SOURCE_REVIEW" and r[9201]["recommended_qty"] is None, r[9201]                       # 8-month item: provisional, never auto
        assert r[9201]["forecast_state"] == "PROVISIONAL" and r[9201]["history_basis_months"] == 8 and r[9201]["forecast_basis"] == "CONSUMPTION_PROVISIONAL", r[9201]
        assert r[9201]["usage_12m"] is None and r[9201]["period_consumption"] is None and r[9201]["net_after_indent"] is None, r[9201]  # no diluted legacy demand
        assert r[9201]["provisional_forecast_qty"] is not None, r[9201]
        assert r[9204]["gate"] == "AUTO_ELIGIBLE" and r[9204]["forecast_state"] == "COMPLETE" and r[9204]["recommended_qty"] is not None, r[9204]   # established row unchanged
        assert r[9202]["forecast_state"] == "UNAVAILABLE" and r[9202]["recommended_qty"] is None, r[9202]
        assert r[9212]["forecast_basis"] == "OPERATOR_PLAN", r[9212]                                                                  # the complete operator plan is authoritative
        assert r[2663]["gate"] != "STOCK_MAPPING_REVIEW", r[2663]                                                                      # A5 stock identity now resolves
        unified = http("POST", "/rpc/proc_pec_s5_unified_plan", {"p_start": month(), "p_end": month(), "p_class": 5, "p_rm_scope": "normal", "p_method": "hybrid", "p_compare_history": True}, "editor")
        assert any(x.get("stock_item_id") == 9201 and x.get("recommended_qty") is None for x in unified), "unified plan lists the provisional item without a quantity"
        # ---- the PR writer: refusals, then a draft in which the provisional line is never an automatic quantity -----------------------------------------
        sig = doc["plan_signature"]
        m = month()
        wr = {"p_pr_number": "HTTP-PR-1", "p_effective_from_date": m, "p_horizon_start_month": m, "p_horizon_end_month": m, "p_material_class_id": 5, "p_rm_scope": "normal",
              "p_method": "hybrid", "p_compare_history": True, "p_generation_filters": {}, "p_notes": None, "p_expected_plan_signature": sig, "p_confirm": True}
        http("POST", "/rpc/proc_pec_s5_generate_pr", wr, None, 401, code="42501")
        http("POST", "/rpc/proc_pec_s5_generate_pr", wr, "outsider", 403, code="42501")
        http("POST", "/rpc/proc_pec_s5_generate_pr", dict(wr, p_confirm=False), "editor", 400, frag="confirmed")
        http("POST", "/rpc/proc_pec_s5_generate_pr", dict(wr, p_expected_plan_signature="0" * 32), "editor", 400, frag="Planning evidence changed")
        assert http("GET", "/proc_pr_header", None, "service") == [], "refusals wrote nothing"
        pr = http("POST", "/rpc/proc_pec_s5_generate_pr", wr, "editor")
        assert pr["status"] == "draft" and pr["review_required_lines"] >= 1 and pr["auto_evidenced_lines"] >= 1, pr
        lines = {x["stock_item_id"]: x for x in http("GET", f"/proc_pr_line?pr_id=eq.{pr['pr_id']}", None, "service")}
        assert float(lines[9201]["requested_qty"]) == 0 and float(lines[9201]["system_suggested_qty"]) == 0, lines[9201]          # provisional: present for review at quantity zero
        assert float(lines[9204]["requested_qty"]) > 0, lines[9204]                                                                 # established: unchanged automatic quantity
        ev = {x["stock_item_id"]: x for x in http("GET", f"/proc_pr_ccf_generation_evidence?pr_id=eq.{pr['pr_id']}", None, "service")}
        assert ev[9201]["decision"] == "IND_DEMAND_SOURCE_REVIEW" and ev[9201]["evidence"]["forecast_state"] == "PROVISIONAL", ev[9201]
        http("POST", "/rpc/proc_pec_s5_generate_pr", dict(wr, p_pr_number="HTTP-PR-2"), "editor", 400, frag="Existing active or draft PR")   # exact-horizon duplicate refused
        # ---- the EI report section: provisional rows are explicit and never established -----------------------------------------------------------------
        sec_args = {"p_kind": "daily", "p_end": (datetime.date.today() - datetime.timedelta(days=1)).isoformat(), "p_section": "material_shortages", "p_limit": 50, "p_offset": 0}
        # the exact public signature is discovered from the catalogue by the harness; a call with the wrong shape would be a 404, not a pass
        sec = http("POST", "/rpc/ei_periodic_report_section_v1", sec_args, "editor")
        assert sec.get("data"), sec
        pri = sec["data"]["ind_requirement_priority"]
        assert pri["contract"] == "IND_REQUIREMENT_PRIORITY_V1" and pri["state"] in ("MIXED", "PROVISIONAL") and pri["evidence"] in ("MIXED", "PROVISIONAL"), pri["state"]
        assert any(i["evidence_state"] == "PROVISIONAL" and i["recommended_qty"] is None and i["basis_text"].startswith("Based on ") for i in pri["items"]), pri["items"][:3]
        http("POST", "/rpc/ei_periodic_report_section_v1", sec_args, None, 401, code="42501")
        http("POST", "/rpc/ei_periodic_report_section_v1", sec_args, "outsider", 403, code="42501")
        # ---- the stock view and the alias table over HTTP ------------------------------------------------------------------------------------------------
        stock = {x["inv_stock_item_id"]: x for x in http("GET", "/v_stock_current_by_item?inv_stock_item_id=in.(2663,2673,2685)", None, "editor")}
        assert float(stock[2663]["qty_value"]) == 7 and float(stock[2673]["qty_value"]) == 10, stock
        # an API caller can neither reactivate, re-point nor delete a retired alias, and cannot retire a current one (the setting alone is never enough)
        for who in ("editor", "service"):
            http("PATCH", "/inv_stock_item_alias?id=eq.1868", {"is_current_stock_alias": True}, who, 400, code="23514", frag="IND_ALIAS_REACTIVATION")
            http("PATCH", "/inv_stock_item_alias?id=eq.1868", {"inv_stock_item_id": 2673}, who, 400, code="23514", frag="IND_ALIAS_RETIRED_IDENTITY")
            http("DELETE", "/inv_stock_item_alias?id=eq.1868", None, who, 400, code="23514", frag="IND_ALIAS_RETIRED_DELETE")
            http("PATCH", "/inv_stock_item_alias?id=eq.2154", {"is_current_stock_alias": False}, who, 400, code="23514", frag="IND_ALIAS_REACTIVATION")
        # a new alias is an ordinary current name by default; creating one already retired needs the privileged transition, which an API caller can never pass
        ins = {"inv_stock_item_id": 2663, "tally_item_name": "Http Insert Probe", "source_system": "tally", "status": "mapped", "source_kind": "consumable", "alias_key": "http insert probe"}
        for who in ("editor", "service"):
            http("POST", "/inv_stock_item_alias", dict(ins, is_current_stock_alias=False), who, 400, code="23514", frag="IND_ALIAS_REACTIVATION")
            http("POST", "/inv_stock_item_alias", dict(ins, is_current_stock_alias=False), who, 400, code="23514", frag="IND_ALIAS_REACTIVATION", headers={"Prefer": "return=minimal"})
        http("POST", "/inv_stock_item_alias", ins, "editor", (201, 204))
        assert [x["is_current_stock_alias"] for x in http("GET", "/inv_stock_item_alias?alias_key=eq.http%20insert%20probe&select=is_current_stock_alias", None, "service")] == [True]
        http("DELETE", "/inv_stock_item_alias?alias_key=eq.http%20insert%20probe", None, "editor", (200, 204))
        retired = http("GET", "/inv_stock_item_alias?is_current_stock_alias=eq.false&select=id", None, "service")
        assert sorted(x["id"] for x in retired) == [1862, 1863, 1867, 1868, 1875, 1892, 2121, 2129], retired
        # ---- rollback, then the old behaviour is exactly back; re-apply, then the new behaviour again --------------------------------------------------------
        stop(proc)
        psql("-1", "-f", rb)
        proc = serve()
        old = review("editor")
        assert all("forecast_state" not in x for x in old["rows"]), "after the rollback the planner document has no provisional contract"
        http("GET", "/v_ind_item_month_evidence", None, "editor", 404, code="PGRST205")
        http("GET", "/inv_stock_item_alias?select=is_current_stock_alias&limit=1", None, "service", 400)                              # the column is gone
        http("PATCH", "/inv_stock_item_alias?id=eq.1868", {"note": "x"}, "editor", (200, 204))                                          # ordinary editing is back to normal
        psql("-c", "UPDATE public.inv_stock_item_alias SET note=NULL WHERE id=1868")
        stop(proc)
        psql("-f", mig)
        proc = serve()
        common("reapplied")
        again = rows(review("editor"))
        assert again[9201]["forecast_state"] == "PROVISIONAL" and again[9201]["recommended_qty"] is None and again[9204]["gate"] == "AUTO_ELIGIBLE", again[9201]
        print("IND_FINAL_641_SIGNED_HTTP_PASS")
    finally:
        stop(proc)


if __name__ == "__main__":
    main()
