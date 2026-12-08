"""Runs only when TALLY_VALIDATOR_PATH points at the PATCHED tally_source_validate.py."""
import importlib.util, os, sys, pytest
p = os.environ.get("TALLY_VALIDATOR_PATH")
pytestmark = pytest.mark.skipif(not p, reason="set TALLY_VALIDATOR_PATH to the patched validator")

def load():
    spec = importlib.util.spec_from_file_location("patched_validator", p)
    m = importlib.util.module_from_spec(spec); sys.modules['patched_validator'] = m; spec.loader.exec_module(m); return m

BODY = b"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><LINEERROR>Could not set 'SVCurrentCompany' to 'X'\n</LINEERROR></DATA></BODY></ENVELOPE>"

def test_lineerror_text_propagates_and_code_and_retryability_unchanged():
    v = load()
    r = v.validate_tally_source(BODY, report_profile=v.PROFILE_VOUCHER_REGISTER)
    assert r.code == "TALLY_LINEERROR" and r.retryable is True
    assert r.detail.startswith("Tally response contains non-empty LINEERROR") and "SVCurrentCompany" in r.detail
    assert "\n" not in r.detail and len(r.detail) < 300

def test_clean_register_still_valid():
    v = load()
    ok = b"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><TALLYMESSAGE><VOUCHER><DATE>20260401</DATE></VOUCHER></TALLYMESSAGE></DATA></BODY></ENVELOPE>"
    assert v.validate_tally_source(ok, report_profile=v.PROFILE_VOUCHER_REGISTER).ok
