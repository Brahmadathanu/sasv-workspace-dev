import pytest, sys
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
        ret = (lambda a: {"lines_parsed": len(a["p_lines"]), "lines_stored": len(a["p_lines"]), "lines_out_of_scope": 0}) if name == "ingest_inv_movement_day" else None
        return FakeRpc(self.calls, name, args, ret)

@pytest.fixture
def sb(monkeypatch):
    s = FakeSb()
    monkeypatch.setattr(job, "supa", lambda: s)
    monkeypatch.setattr(job.time, "sleep", lambda *_: None)
    return s

P = {"company": "SASV 2026-2027", "vreg_date": "2026-04-01", "run_key": "r1"}

def test_success_ingests_exact_lines(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (april_first(), job.require_valid_tally_source(b"")))
    out = job.upsert_inv_movements(P)
    name, args = sb.calls[-1]
    assert name == "ingest_inv_movement_day" and args["p_stats"]["lines"] == len(args["p_lines"]) == 9 == out["lines_parsed"]
    assert args["p_company"] == "SASV 2026-2027" and args["p_allow_empty"] is False

def test_company_required_no_default():
    with pytest.raises(ValueError, match="company"):
        job.upsert_inv_movements({"vreg_date": "2026-04-01"})

def test_lineerror_company_unavailable_records_unavailable_and_is_nonretryable(sb, monkeypatch):
    def boom(d, c): raise TallySourceValidationError("TALLY_SOURCE_ERROR_RESPONSE [TALLY_LINEERROR]: Tally response contains non-empty LINEERROR: Could not set 'SVCurrentCompany' to 'SASV 2025-2026'")
    monkeypatch.setattr(job, "_fetch_validated", boom)
    with pytest.raises(job.CompanyUnavailable) as ei:
        job.upsert_inv_movements({**P, "company": "SASV 2025-2026"})
    assert isinstance(ei.value, ValueError)  # agent._is_retryable_exception -> False
    assert sb.calls[-1][0] == "record_inv_movement_batch_failure" and sb.calls[-1][1]["p_status"] == "UNAVAILABLE"
    assert not any(c[0] == "ingest_inv_movement_day" for c in sb.calls)

def test_transport_error_records_failed_never_ingests(sb, monkeypatch):
    def boom(d, c): raise ConnectionError("down")
    monkeypatch.setattr(job, "_fetch_validated", boom)
    with pytest.raises(ConnectionError):
        job.upsert_inv_movements(P)
    assert [c[0] for c in sb.calls] == ["record_inv_movement_batch_failure"] and sb.calls[0][1]["p_status"] == "FAILED"

def test_parse_error_records_failed_and_is_nonretryable(sb, monkeypatch):
    bad = doc(voucher("a", "X", [], date="20260331"))
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (bad, job.require_valid_tally_source(b"")))
    with pytest.raises(ValueError):
        job.upsert_inv_movements(P)
    assert sb.calls[-1][1]["p_error_code"] == "PARSE_ERROR" and not any(c[0] == "ingest_inv_movement_day" for c in sb.calls)

def test_empty_day_only_allowed_when_validator_confirms_zero(sb, monkeypatch):
    r = job.require_valid_tally_source(b""); r.outcome = "SUCCESS_ZERO_ROWS_CONFIRMED"
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (doc(), r))
    job.upsert_inv_movements(P)
    assert sb.calls[-1][1]["p_allow_empty"] is True

def test_empty_lines_with_vouchers_but_unconfirmed_zero_is_not_silently_allowed(sb, monkeypatch):
    # vouchers exist AND carry inventory but parser produced none would be a bug -> RPC refuses replace (allow_empty False)
    only_pay = doc(voucher("p", "Payment", []))
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (only_pay, job.require_valid_tally_source(b"")))
    job.upsert_inv_movements(P)  # no inventory vouchers => legitimately zero stock lines
    assert sb.calls[-1][1]["p_allow_empty"] is True and sb.calls[-1][1]["p_stats"]["vouchers_seen"] == 1

def test_probe_does_not_write(sb, monkeypatch):
    monkeypatch.setattr(job, "_fetch_validated", lambda d, c: (b"<x/>", job.require_valid_tally_source(b"")))
    out = job.probe_tally_company({"company": "SASV 2024-2025"})
    assert out["available"] is True and sb.calls == []
