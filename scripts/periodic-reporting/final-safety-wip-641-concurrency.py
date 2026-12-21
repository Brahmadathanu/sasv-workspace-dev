"""Deterministic multi-connection and signed-HTTP admission-control test (#641 final safety package).

Disposable CI fixture only (invoked by api.py against the bank_http_fixture clone with a loopback PostgREST and an
ephemeral JWT key; never run against a linked database). Python standard library plus the psql client only.

Determinism: the first request is held *inside* the expensive computation by a fixture wrapper around one canonical source
function (public.ei_sales_refresh_status) that blocks on a fixture advisory lock owned by a separate psql session. The marker
that the expensive computation is in progress is a backend waiting on that fixture lock; the marker that a second computation
started would be a second waiter.
"""
import base64
import hashlib
import hmac
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

BASE = os.environ["CONC_BASE"]
KEY = os.environ["CONC_KEY"]
DB = os.environ.get("CONC_DB", "bank_http_fixture")
HOLD = 7770001  # fixture-only lock id; the production report gate is (641221, 1)
ISSUER_A, ISSUER_B, READER, NOBODY = 1, 4, 2, 3
assert DB == "bank_http_fixture" and os.environ.get("PGHOST", "localhost") in ("localhost", "127.0.0.1"), "disposable loopback fixture only"


def psql(sql, db=DB):
    out = subprocess.run(["psql", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", sql], check=True, capture_output=True, text=True)
    return out.stdout.strip()


def enc(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def token(identity):
    claims = {"role": "authenticated", "exp": int(time.time()) + 120, "sub": f"00000000-0000-0000-0000-{identity:012d}"}
    data = enc(b'{"alg":"HS256","typ":"JWT"}') + b"." + enc(json.dumps(claims).encode())
    return (data + b"." + enc(hmac.new(KEY.encode(), data, hashlib.sha256).digest())).decode()


def call(name, body=None, identity=ISSUER_A, get=False, timeout=90):
    """Returns (status, json, seconds)."""
    headers = {"Content-Type": "application/json"}
    if identity:
        headers["Authorization"] = "Bearer " + token(identity)
    url = BASE + "/rpc/ei_periodic_" + name + "_v1"
    if get:
        url += "?" + "&".join(f"{k}={v}" for k, v in (body or {}).items())
        req = urllib.request.Request(url, headers=headers)
    else:
        req = urllib.request.Request(url, json.dumps(body or {}).encode(), headers)
    start = time.monotonic()
    try:
        response = urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as exc:
        response = exc
    with response:
        raw = response.read()
        status = response.status
    return status, (json.loads(raw) if raw else None), time.monotonic() - start


def waiters():
    return int(psql(f"SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND NOT granted AND objid={HOLD}"))


def gates():
    return int(psql("SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND granted AND classid=641221 AND objid=1 AND objsubid=2"))


def wait_for(predicate, what, limit=15):
    end = time.monotonic() + limit
    while time.monotonic() < end:
        if predicate():
            return
        time.sleep(0.05)
    raise AssertionError("timed out waiting for " + what)


class Holder:
    """Separate session holding the fixture lock until released."""

    def __init__(self):
        self.proc = subprocess.Popen(["psql", "-X", "-At", "-d", DB], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.proc.stdin.write(f"BEGIN;\nSELECT pg_advisory_xact_lock({HOLD});\nSELECT 'HELD';\n")
        self.proc.stdin.flush()
        for line in self.proc.stdout:
            if "HELD" in line:
                break

    def release(self):
        self.proc.stdin.write("COMMIT;\n\\q\n")
        self.proc.stdin.flush()
        self.proc.wait(timeout=10)


def background(*args, **kw):
    box = {}

    def run():
        try:
            box["r"] = call(*args, **kw)
        except Exception as exc:  # noqa: BLE001 - surfaced by the caller
            box["e"] = exc
    t = threading.Thread(target=run)
    t.start()
    return t, box


def busy(label, name, body, identity=ISSUER_A, get=False):
    status, result, elapsed = call(name, body, identity, get, timeout=10)
    assert status == 409, (label, status, result)
    assert result == {"code": "PT409", "details": None, "hint": None, "message": "REPORT_GENERATION_BUSY"}, (label, result)
    assert elapsed < 1.0, (label, "busy refusal must be immediate", elapsed)
    return elapsed


def setup():
    # A second authorised issuer, disposable clone only: the lock is not keyed by actor, so a different actor must be refused equally.
    psql("""CREATE OR REPLACE FUNCTION public.ei_can_read_executive() RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT auth.uid() IN ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000004') $$;
CREATE OR REPLACE FUNCTION public.app_has_permission(text,text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT auth.uid() IN ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004') $$;
CREATE OR REPLACE FUNCTION public.ei_capabilities() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('entry',jsonb_build_object('view',public.ei_can_read_executive(),'edit',issuer),
 'lenses',(SELECT jsonb_object_agg(k,jsonb_build_object('view',issuer OR k='sales'))
 FROM unnest(ARRAY['finance','sales','production','materials','finished_goods','alerts']) k),
 'specialized',jsonb_build_object('export',jsonb_build_object('view',issuer)),
 'controls',jsonb_build_object('finance_export',issuer))
 FROM (SELECT auth.uid() IN ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004') issuer) x $$;""")
    rtype = psql("SELECT pg_get_function_result('public.ei_sales_refresh_status()'::regprocedure)")
    psql(f"""ALTER FUNCTION public.ei_sales_refresh_status() RENAME TO ei_sales_refresh_status_orig;
CREATE FUNCTION public.ei_sales_refresh_status() RETURNS {rtype} LANGUAGE plpgsql STABLE AS $$
BEGIN PERFORM pg_advisory_xact_lock({HOLD}); RETURN public.ei_sales_refresh_status_orig(); END $$""")


def teardown():
    psql("""DROP FUNCTION IF EXISTS public.ei_sales_refresh_status();
ALTER FUNCTION public.ei_sales_refresh_status_orig() RENAME TO ei_sales_refresh_status""")


def main():
    daily = {"p_kind": "daily", "p_end": "2026-12-14"}
    month = {"p_kind": "monthly", "p_end": "2026-11-30"}
    assert gates() == 0 and waiters() == 0
    setup()
    psql("NOTIFY pgrst, 'reload schema'")  # PostgREST caches function settings; the migration changed the section RPC settings
    time.sleep(1.5)
    try:
        # Baseline: nothing held, an idle report completes and leaves no lock behind (pool reuse over several requests).
        for _ in range(3):
            status, doc, _ = call("report_document", daily)
            assert status == 200 and doc["generation_state"] == "ON_DEMAND"
            assert gates() == 0, "gate must not outlive the transaction"
        hold = Holder()
        first, box = background("report_document", daily, ISSUER_A)
        wait_for(lambda: waiters() == 1, "first computation to enter the expensive path")
        assert gates() == 1, "exactly one report gate is held while the first computation runs"
        # ---- busy matrix: every refusal is machine readable, immediate, empty of data, and starts no second computation ----
        timings = []
        timings.append(busy("same actor same report", "report_document", daily))
        timings.append(busy("different actor same report", "report_document", daily, ISSUER_B))
        timings.append(busy("different actor different report", "report_document", month, ISSUER_B))
        timings.append(busy("weekly", "report_document", {"p_kind": "weekly", "p_end": "2026-12-13"}))
        timings.append(busy("different date", "report_document", {"p_kind": "daily", "p_end": "2026-12-13"}, ISSUER_B))
        timings.append(busy("statement selection", "report_document", {"p_kind": "wip", "p_end": "2026-11-30", "p_stages": ["FG_BULK"]}))
        timings.append(busy("statement default", "report_document", {"p_kind": "wip", "p_end": "2026-11-30"}, ISSUER_B))
        timings.append(busy("three-argument document", "report_document", dict(daily, p_stages=None)))
        timings.append(busy("legacy generate", "generate", daily))
        timings.append(busy("section", "report_section", dict(daily, p_section="sales_territory"), ISSUER_B))
        timings.append(busy("manufacturing trial", "manufacturing_trial", {"p_stages": ["FG_BULK"]}))
        timings.append(busy("GET document", "report_document", daily, get=True))
        assert waiters() == 1 and gates() == 1, "a refused request must not reach the expensive computation"
        # a simultaneous burst: all refused, still one computation
        results = []
        threads = [threading.Thread(target=lambda i=i: results.append(call("report_document", month if i % 2 else daily, ISSUER_A if i % 3 else ISSUER_B, timeout=10))) for i in range(8)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        assert len(results) == 8 and all(s == 409 and r["message"] == "REPORT_GENERATION_BUSY" and e < 1.5 for s, r, e in results), results
        assert waiters() == 1 and gates() == 1
        # unauthorised, invalid and unrelated requests are never answered "busy"
        for who, expected in ((None, 401), (READER, 403), (NOBODY, 403)):
            status, result, _ = call("report_document", daily, who, timeout=10)
            assert status == expected and result.get("code") != "PT409", (who, status, result)
            status, result, _ = call("generate", daily, who, timeout=10)
            assert status == expected and result.get("code") != "PT409", (who, status, result)
        # section-level authorisation is decided before admission: under contention an unauthorised section is WITHHELD (never 409), an authorised one is refused busy
        for who in (None, NOBODY):
            status, result, _ = call("report_section", dict(daily, p_section="sales_territory"), who, timeout=10)
            assert status == (401 if who is None else 403) and result.get("code") != "PT409", (who, status, result)
        for section in ("production_summary", "finance", "kyc", "materials", "alerts"):
            started = time.time()
            status, result, _ = call("report_section", dict(daily, p_section=section), READER, timeout=10)
            assert status == 200 and result["status"] == "WITHHELD" and result["data"] is None and time.time() - started < 1.5, (section, status, result)
        status, result, _ = call("report_section", dict(daily, p_section="sales_territory"), READER, timeout=10)
        assert status == 409 and result["message"] == "REPORT_GENERATION_BUSY" and result["code"] == "PT409", ("authorised section must be busy", status, result)
        status, result, _ = call("report_section", dict(daily, p_section="sales_daily"), READER, timeout=10)  # not applicable for a daily report: decided before admission
        assert status == 200 and result["status"] == "NOT_APPLICABLE", result
        status, result, _ = call("report_section", dict(daily, p_section="no_such_section"), READER, timeout=10)
        assert status == 400 and result["code"] == "22023", result
        assert waiters() == 1 and gates() == 1
        status, result, _ = call("report_document", {"p_kind": "daily", "p_end": "2027-12-18"}, timeout=10)
        assert status == 400 and result["code"] == "22023", result
        status, result, _ = call("report_document", dict(daily, p_stages=["WIP"]), timeout=10)
        assert status == 400 and result["code"] == "22023", result
        status, result, _ = call("report_document", {"p_kind": "wip", "p_end": "2026-11-30", "p_stages": ["NOPE"]}, timeout=10)
        assert status == 400 and result["code"] == "22023", result
        status, result, _ = call("report_section", dict(daily, p_section="sales_territory", p_limit=999), timeout=10)
        assert status == 400 and result["code"] == "22023", result
        status, result, _ = call("manufacturing_trial", {"p_stages": []}, timeout=10)
        assert status == 400 and result["code"] == "22023", result
        status, ctx, _ = call("report_context", daily, timeout=10)
        assert status == 200 and ctx["kind"] == "daily"
        with urllib.request.urlopen(urllib.request.Request(BASE + "/rpc/ei_capabilities", b"{}", {"Content-Type": "application/json", "Authorization": "Bearer " + token(ISSUER_A)}), timeout=10) as r:
            assert r.status == 200, "unrelated endpoints are not gated"
        assert waiters() == 1 and gates() == 1
        # ---- release: the first request completes with its full document; the gate is free; the next request succeeds ----
        hold.release()
        first.join(60)
        status, doc, _ = box["r"]
        assert status == 200 and doc["report_id"] == "sasv:daily:2026-12-14" and doc["generation_state"] == "ON_DEMAND" and set(doc["sections"]), (status, doc if status != 200 else "")
        wait_for(lambda: gates() == 0, "gate release after completion", 5)
        status, doc, _ = call("report_document", month, ISSUER_B)
        assert status == 200 and doc["kind"] == "monthly"
        assert gates() == 0
        print("admission: busy refusals", [round(t, 3) for t in timings], "max", round(max(timings), 3), "s")

        # ---- cancellation releases the gate ----
        hold = Holder()
        first, box = background("report_document", daily, ISSUER_A)
        wait_for(lambda: waiters() == 1, "computation (cancel case)")
        busy("cancel case busy", "report_document", daily, ISSUER_B)
        psql(f"SELECT pg_cancel_backend(pid) FROM pg_locks WHERE locktype='advisory' AND NOT granted AND objid={HOLD}")
        first.join(30)
        status, result, _ = box["r"]
        assert status in (500, 503) and result["code"] == "57014", (status, result)
        wait_for(lambda: gates() == 0, "gate release after cancel", 5)
        hold.release()
        assert call("report_document", daily, ISSUER_B)[0] == 200
        status, result, _ = call("report_section", dict(daily, p_section="sales_territory"), READER)
        assert status == 200 and result["status"] != "WITHHELD", (status, result)  # the authorised section recovers once the gate is free
        # ---- a disconnected backend releases the gate and the pool recovers ----
        hold = Holder()
        first, box = background("report_document", month, ISSUER_A)
        wait_for(lambda: waiters() == 1, "computation (disconnect case)")
        psql(f"SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype='advisory' AND NOT granted AND objid={HOLD}")
        first.join(30)
        status, result, _ = box["r"]
        assert status >= 500 and result is not None, (status, result)
        wait_for(lambda: gates() == 0, "gate release after disconnect", 5)
        hold.release()
        for _ in range(3):  # connection pool reuse after the terminated backend
            status, doc, _ = call("report_document", daily, ISSUER_B)
            if status == 200:
                break
            time.sleep(0.5)
        assert status == 200 and gates() == 0
        # ---- timeout: the HTTP layer enforces the existing 30 s ceiling over the *whole* computation (the role default is 8 s) ----
        hold = Holder()
        status, result, elapsed = call("report_document", daily, ISSUER_A, timeout=60)
        assert status in (500, 503) and result["code"] == "57014" and 29.0 <= elapsed <= 33.0, (status, result, elapsed)
        wait_for(lambda: gates() == 0, "gate release after timeout", 5)
        assert waiters() == 0, "the timed-out backend left the fixture lock queue"
        hold.release()
        assert call("report_document", daily, ISSUER_B)[0] == 200 and gates() == 0
        print("admission: ceiling enforced at", round(elapsed, 2), "s and the gate was released")
        # ---- the section RPC now carries the same 30 s ceiling as the other heavy paths (it exceeds the 8 s role default only with it) ----
        hold = Holder()
        section, box = background("report_section", dict(daily, p_section="sales_refresh"), ISSUER_A)
        wait_for(lambda: waiters() == 1, "section computation")
        busy("section busy while computing", "report_document", daily, ISSUER_B)
        time.sleep(8.6)
        assert section.is_alive(), "section must still be computing past the 8 s role default"
        hold.release()
        section.join(30)
        status, part, elapsed = box["r"]
        assert status == 200 and part["section"] == "sales_refresh" and elapsed >= 8.6, (status, part, elapsed)
        wait_for(lambda: gates() == 0, "gate release after section", 5)
        assert psql("SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND classid=641221") == "0"
        assert psql("SELECT count(*) FROM pg_class WHERE relname ILIKE '%admission%' OR relname ILIKE '%report_queue%'") == "0", "no table or queue was created"
    finally:
        teardown()
    print("FINAL_SAFETY_WIP_641_CONCURRENCY_PASS")


main()
