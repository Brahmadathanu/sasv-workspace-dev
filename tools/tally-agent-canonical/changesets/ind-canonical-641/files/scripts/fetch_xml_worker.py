"""Child-only fetch execution; never claims or completes a database job."""
import json
import os
import sys
import traceback

_DETERMINISTIC_ERRORS = frozenset({"TokenResolutionError", "IndSourceError"})
_INV_DISPATCH = frozenset({"inv_movement_upsert.xml", "inv_company_probe.xml", "inv_movement_census.xml"})


def main():
    if len(sys.argv) != 2:
        print("Expected one JSON argument", file=sys.stderr)
        return 2
    try:
        params = json.loads(sys.argv[1])
        if not isinstance(params, dict):
            raise ValueError("Expected JSON object")
        # Canonical inventory jobs (RM/PM/IND) ride the existing FETCH_XML channel. Imported lazily so
        # that any problem in the inventory modules can never affect ordinary Tally report fetches.
        if os.path.basename(str(params.get("request_path", ""))).lower() in _INV_DISPATCH:
            from .inv_movement_job import run_dispatch
            return run_dispatch(params["request_path"], params.get("tokens"))
        # IND stock / FUEL stock / item monthly summary (#641): report-specific acquisition (one request, run-scoped
        # immutable object + manifest).  Recognised by exact template file name only; every other report keeps the
        # generic chunked path below.  Imported lazily for the same isolation reason as the inventory modules.
        from .ind_acquisition import is_ind_request
        if is_ind_request(params.get("request_path")):
            from .ind_acquisition import fetch_ind_report
            fetch_ind_report(params["request_path"], params["save_key"], params.get("tokens"))
            return 0
        from .tally_fetch_generic import fetch_and_upload
        fetch_and_upload(params["request_path"], params["save_key"], params.get("tokens"))
        return 0
    except (ValueError, ) as exc:
        # Deterministic request/contract defects (unresolved or conflicting tokens, IND source contract) are not
        # transient: exit 3 so the guard fails the job without burning the retry budget.
        traceback.print_exc(file=sys.stderr)
        return 3 if type(exc).__name__ in _DETERMINISTIC_ERRORS else 1
    except Exception:
        traceback.print_exc(file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
