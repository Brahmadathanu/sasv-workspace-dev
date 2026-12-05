"""Test harness: stub the two agent modules with side effects (.common, .tally_source_validate)
so inv_movement_* can be unit-tested without Supabase/Tally. The real validator is exercised by
test_validator_patch.py when TALLY_VALIDATOR_PATH points at the patched file."""
import sys, types, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import scripts  # noqa: E402

common = types.ModuleType("scripts.common")
common.TALLY_URL = "http://127.0.0.1:9011"
common.LOGS = []
common.log = lambda m: common.LOGS.append(m)
common.supa = lambda: None
sys.modules["scripts.common"] = common

val = types.ModuleType("scripts.tally_source_validate")
val.PROFILE_VOUCHER_REGISTER = "voucher_register"
class TallySourceValidationError(Exception):
    def __init__(self, msg, code="TALLY_LINEERROR", retryable=True):
        super().__init__(msg); self.code = code; self.retryable = retryable
val.TallySourceValidationError = TallySourceValidationError
class _R:  # validation result stub
    def __init__(self, outcome="SUCCESS"): self.outcome = outcome
val._R = _R
val.require_valid_tally_source = lambda raw, report_profile=None: _R()
sys.modules["scripts.tally_source_validate"] = val
