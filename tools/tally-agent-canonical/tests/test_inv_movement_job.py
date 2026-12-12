import pytest
from scripts import inv_movement_job as job
from scripts.tally_source_validate import TallySourceValidationError
from test_inv_movement_parse import april_first, doc, voucher, FW

class FakeRpc:
    def __init__(self, store, name, args, ret): self.store, self.name, self.args, self.ret = store, name, args, ret
    def execute(self):
        self.store.append((self.name, self.args))
        class R: pass
        r = R(); r.data = self.ret(self.args) if self.ret else None
        return r

class FakeSb:
    def __init__(self): self.calls = []
    def rpc(self, name, args):
        ret = None
        if name == "ingest_inv_movement_day":
            ret = lambda a: {"lines_parsed": len(a["p_lines"]), "lines_stored": len(a["p_lines"]), "lines_evidence_only": 0,
                             "unclassified_lines": 0, "unmapped_relevant_lines": 0, "norm_issue_lines": 0, "moved_vouchers": 0}
        return FakeRpc(self.calls, name, args, ret)
    def names(self): return [c[0] for c in self.calls]
    def last(self, n): return [c for c in self.calls if c[0] == n][-1][1]

@pytest.fixture
def sb(monkeypatch):
    s = FakeSb(); monkeypatch.setattr(job, "supa", lambda: s); monkeypatch.setattr(job.time, "sleep", lambda *_: None)
    return s

P = {"company": "SASV 2026-2027", "vreg_date": "2026-04-01", "run_key": "r1"}
OK = lambda: job.require_valid_tally_source(b"")

def test_success_ingests_exact_lines_and_writes_receipt(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (april_first(), OK()))
    job.run_action("upsert", P)
    args = sb.last("ingest_inv_movement_day")
    assert args["p_stats"]["lines"] == len(args["p_lines"]) == 9 and args["p_company"] == "SASV 2026-2027" and args["p_allow_empty"] is False
    r = sb.last("record_inv_movement_receipt")["p_receipt"]
    assert r["outcome"] == "SUCCESS" and r["company"] == "SASV 2026-2027" and r["vreg_date"] == "2026-04-01"
    assert r["parser_version"] == job.PARSER_VERSION and r["lines_parsed"] == 9 and r["source_hash"] and r["host"]

def test_company_required_no_default(sb):
    with pytest.raises(ValueError, match="company"):
        job.run_action("upsert", {"vreg_date": "2026-04-01"})
    assert sb.last("record_inv_movement_receipt")["p_receipt"]["outcome"] == "FAILED"

def test_company_unavailable_records_unavailable_receipt_and_batch(sb, monkeypatch):
    def boom(d, c): raise TallySourceValidationError("TALLY_SOURCE_ERROR_RESPONSE [TALLY_LINEERROR]: Tally response contains non-empty LINEERROR: Could not set 'SVCurrentCompany' to 'SASV 2025-2026'")
    monkeypatch.setattr(job, "_fetch_validated", boom)
    with pytest.raises(job.CompanyUnavailable):
        job.run_action("upsert", {**P, "company": "SASV 2025-2026"})
    assert sb.last("record_inv_movement_batch_failure")["p_status"] == "UNAVAILABLE"
    r = sb.last("record_inv_movement_receipt")["p_receipt"]
    assert r["outcome"] == "UNAVAILABLE" and "SVCurrentCompany" in r["failure_reason"] and "ingest_inv_movement_day" not in sb.names()

def test_transport_error_failed_no_ingest(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (_ for _ in ()).throw(ConnectionError("down")))
    with pytest.raises(ConnectionError): job.run_action("upsert", P)
    assert "ingest_inv_movement_day" not in sb.names() and sb.last("record_inv_movement_batch_failure")["p_status"] == "FAILED"

def test_parse_error_failed_no_ingest(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (doc(voucher("a", "X", [], date="20260331")), OK()))
    with pytest.raises(ValueError): job.run_action("upsert", P)
    assert sb.last("record_inv_movement_batch_failure")["p_error_code"] == "PARSE_ERROR" and "ingest_inv_movement_day" not in sb.names()

def test_zero_voucher_day_allowed_empty(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (doc(), OK()))
    job.run_action("upsert", P)
    assert sb.last("ingest_inv_movement_day")["p_allow_empty"] is True

def test_secrets_are_redacted_from_receipts():
    t = job.sanitize_text("fail eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abcdefghijklmnop postgresql://u:p@h/db apikey=abc123")
    assert "eyJ" not in t and "postgresql://" not in t and "abc123" not in t

def test_probe_writes_receipt_only(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (b"<x/>", OK()))
    job.run_action("probe", {"company": "SASV 2024-2025"})
    assert sb.names() == ["record_inv_movement_receipt"] and sb.last("record_inv_movement_receipt")["p_receipt"]["action"] == "probe"

def test_census_aggregate_only_with_fuel_lines(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (april_first(), OK()))
    job.run_action("census", P)
    d = sb.last("record_inv_movement_receipt")["p_receipt"]["details"]
    assert any(c["voucher_type"] == "Firewood - Issue" and c["lines"] == 8 for c in d["combos"])
    assert sum(1 for f in d["fuel_lines"] if f["voucher_type"] == "Firewood - Issue") == 8
    assert "ingest_inv_movement_day" not in sb.names()

def test_dispatch_exit_codes(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (april_first(), OK()))
    assert job.run_dispatch(r"D:\\tally-agent\\config\\requests\\inv_movement_upsert.xml", P) == 0
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (_ for _ in ()).throw(ConnectionError("x")))
    assert job.run_dispatch("inv_movement_upsert.xml", P) == 1
    assert job.run_dispatch("rm_stock_and_rate_request.xml", P) == 2


def test_structure_evidence_is_recorded_and_kept_out_of_ingest_stats(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (april_first(), OK()))
    job.run_action("upsert", P)
    assert "structure" not in sb.last("ingest_inv_movement_day")["p_stats"]
    a = sb.last("record_inv_movement_structure")
    assert a["p_company"] == "SASV 2026-2027" and a["p_parser_version"] == job.PARSER_VERSION
    assert a["p_structure"]["unsupported_allocations"] == 0 and a["p_structure"]["supported_allocations"] == 9
    assert "structure" in sb.last("record_inv_movement_receipt")["p_receipt"]["details"]
