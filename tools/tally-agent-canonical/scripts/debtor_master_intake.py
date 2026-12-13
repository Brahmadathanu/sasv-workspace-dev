"""Validate and submit an office export of authoritative Tally debtor masters."""

import argparse
import json
import os
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def checked_text(value, length):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= length:
        raise ValueError("Missing or invalid debtor master identifier or name")
    if any(ord(character) < 32 for character in value):
        raise ValueError("Control characters are invalid in debtor master fields")
    return value.strip()


def read_master(path, company_key):
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(data, dict) or set(data) != {"company_key", "ledgers"}:
        raise ValueError("Expected a company-scoped debtor master manifest")
    if checked_text(data["company_key"], 150) != company_key:
        raise ValueError("Manifest company does not match the configured company")
    if not isinstance(data["ledgers"], list) or not data["ledgers"]:
        raise ValueError("Expected a non-empty authoritative ledger export")
    rows = {}
    for row in data["ledgers"]:
        if not isinstance(row, dict) or set(row) != {"ledger_key", "ledger_name"}:
            raise ValueError("Ledger records must contain only the stable key and name")
        key = checked_text(row["ledger_key"], 150)
        name = checked_text(row["ledger_name"], 200)
        if key in rows and rows[key] != name:
            raise ValueError("One stable ledger key has conflicting names")
        rows[key] = name
    return rows


def submit_master(project_ref, service_key, company_key, rows):
    url = f"https://{project_ref}.supabase.co/rest/v1/rpc/ei_debtor_tally_master_observe"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    for key, name in rows.items():
        payload = {
            "p_company_key": company_key,
            "p_ledger_key": key,
            "p_ledger_name": name,
        }
        request = Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers)
        try:
            with urlopen(request, timeout=30) as response:
                response.read()
        except HTTPError as error:
            raise RuntimeError(f"Master intake returned HTTP {error.code}. The same manifest can be retried.") from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--company-key", required=True)
    parser.add_argument("--project-ref", help="Omit for validation without submission")
    args = parser.parse_args()
    try:
        company_key = checked_text(args.company_key, 150)
        rows = read_master(args.manifest, company_key)
        if args.project_ref is not None:
            if len(args.project_ref) != 20 or any(c not in "abcdefghijklmnopqrstuvwxyz0123456789" for c in args.project_ref):
                raise ValueError("Expected a Supabase project ref")
            submit_master(args.project_ref, os.environ["SASV_KYC_ETL_SERVICE_KEY"], company_key, rows)
        print(f"{'Submitted' if args.project_ref else 'Validated'} {len(rows)} debtor master records")
        return 0
    except (OSError, KeyError, ValueError, RuntimeError) as error:
        print(f"Debtor master intake failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
