"""Child-only fetch execution; never claims or completes a database job."""
import json
import ntpath
import sys
import traceback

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
        if ntpath.basename(str(params.get("request_path", ""))).lower() in _INV_DISPATCH:
            from .inv_movement_job import run_dispatch
            return run_dispatch(params["request_path"], params.get("tokens"))
        from .tally_fetch_generic import fetch_and_upload
        fetch_and_upload(params["request_path"], params["save_key"], params.get("tokens"))
        return 0
    except Exception:
        traceback.print_exc(file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
