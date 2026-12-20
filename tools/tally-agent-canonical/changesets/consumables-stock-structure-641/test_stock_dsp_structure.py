"""Runs only when TALLY_VALIDATOR_PATH points at the validator carrying tally_source_validate_stock_dsp_structure.patch."""
import importlib.util, os, sys, pytest
p = os.environ.get("TALLY_VALIDATOR_PATH")
pytestmark = pytest.mark.skipif(not p, reason="set TALLY_VALIDATOR_PATH to the patched validator")

def load():
    spec = importlib.util.spec_from_file_location("stock_dsp_validator", p)
    m = importlib.util.module_from_spec(spec); sys.modules["stock_dsp_validator"] = m; spec.loader.exec_module(m); return m

FULL_EMPTY = b"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA></DATA></BODY></ENVELOPE>"
WITH_ITEMS = b"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><DSPACCNAME><DSPDISPNAME>Item A</DSPDISPNAME></DSPACCNAME></DATA></BODY></ENVELOPE>"

def test_items_still_succeed():
    v = load(); r = v.validate_tally_source(WITH_ITEMS, report_profile=v.PROFILE_STOCK_DSP)
    assert r.ok and r.code == "VALID_STOCK_DSP"

def test_fully_structured_empty_report_is_still_confirmed_zero():
    v = load(); r = v.validate_tally_source(FULL_EMPTY, report_profile=v.PROFILE_STOCK_DSP)
    assert r.ok and r.code == "VALID_EMPTY_STOCK_DSP"

@pytest.mark.parametrize("body", [b"<ENVELOPE></ENVELOPE>", b"<ENVELOPE/>", b"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER></ENVELOPE>", b"<ENVELOPE><BODY></BODY></ENVELOPE>"])
def test_bare_or_truncated_envelope_is_not_a_success(body):
    v = load(); r = v.validate_tally_source(body, report_profile=v.PROFILE_STOCK_DSP)
    assert not r.ok and r.code == "MISSING_STOCK_DSP_STRUCTURE" and r.retryable is True

def test_other_profiles_unchanged():
    v = load(); r = v.validate_tally_source(b"<ENVELOPE></ENVELOPE>", report_profile=v.PROFILE_GROUP_SUMMARY_DSP)
    assert r.code != "MISSING_STOCK_DSP_STRUCTURE"
