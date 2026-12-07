#!/usr/bin/env python3
"""Install the reviewed inventory consumer and capture a bounded opening export."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from xml.sax.saxutils import escape
import xml.etree.ElementTree as ET

AGENT_PACKAGE = Path(__file__).resolve().parent
TEMPLATE = AGENT_PACKAGE.parents[1] / (
    "docs/inventory-consumption-integrity/prepared/INVENTORY_OPENING_BALANCE_COLLECTION.xml"
)
MAX_RESPONSE_BYTES = 20 * 1024 * 1024
REGISTERED_YEARS = {
    "SASV 2024-2025": "20240401",
    "SASV 2025-2026": "20250401",
    "SASV 2026-2027": "20260401",
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch_opening(url, company):
    endpoint = urlsplit(url)
    if (
        endpoint.scheme != "http"
        or endpoint.hostname not in {"127.0.0.1", "localhost", "::1"}
        or endpoint.username or endpoint.password or endpoint.query or endpoint.fragment
    ):
        raise ValueError("Use the installed Tally loopback HTTP listener")
    body = TEMPLATE.read_text(encoding="utf-8")
    payload = body.replace("{{company}}", escape(company)).replace(
        "{{fy_from}}", REGISTERED_YEARS[company]
    ).encode()
    client = build_opener(ProxyHandler({}), NoRedirect())
    with client.open(Request(url, data=payload, headers={"Content-Type": "text/xml"}), timeout=60) as response:
        result = response.read(MAX_RESPONSE_BYTES + 1)
    if not result or len(result) > MAX_RESPONSE_BYTES:
        raise ValueError("Missing or oversized Tally response")
    # The probe needs an explicit stock opening element. Generic stock/rate
    # exports and Tally error envelopes are insufficient for acceptance.
    if b"<!DOCTYPE" in result.upper().replace(b"\x00", b""):
        raise ValueError("Unexpected document type in Tally XML")
    tree = ET.fromstring(result)
    if tree.find(".//LINEERROR") is not None:
        raise ValueError("Tally returned a report error")
    openings = sum(
        1 for element in tree.iter()
        if element.tag.split("}")[-1].upper() == "OPENINGBALANCE"
        and element.text and element.text.strip()
    )
    if not openings:
        raise ValueError("No explicit opening-balance values returned")
    return payload, result, openings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--agent-root", type=Path, required=True)
    parser.add_argument("--tally-url", default="http://127.0.0.1:9011/")
    parser.add_argument("--company", choices=REGISTERED_YEARS, default="SASV 2024-2025")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--verify-only", action="store_true")
    mode.add_argument("--rollback", metavar="INSTALLER_BACKUP")
    args = parser.parse_args()

    install = [
        sys.executable, str(AGENT_PACKAGE / "install_agent_files.py"),
        "--agent-root", str(args.agent_root),
    ]
    if args.rollback:
        subprocess.run([*install, "--rollback", args.rollback], check=True)
        return
    if args.verify_only:
        subprocess.run([*install, "--verify"], check=True)
        return

    subprocess.run([*install, "--dry-run"], check=True)
    payload, result, openings = fetch_opening(args.tally_url, args.company)
    output = args.agent_root / "work" / "inventory-opening-evidence"
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    run = output / stamp
    run.mkdir(parents=True)
    (run / "request.xml").write_bytes(payload)
    (run / "opening-response.xml").write_bytes(result)
    receipt = (
        f"company={args.company}\nfinancial_year_start={REGISTERED_YEARS[args.company]}\n"
        f"request_sha256={sha256(payload).hexdigest()}\nresponse_sha256={sha256(result).hexdigest()}\n"
        f"response_bytes={len(result)}\nexplicit_opening_values={openings}\n"
    )
    (run / "receipt.txt").write_text(receipt, encoding="utf-8")
    print(f"Opening evidence captured at {run}. Compare sampled quantities and units in Tally.")
    subprocess.run([*install, "--apply"], check=True)
    subprocess.run([*install, "--verify"], check=True)


if __name__ == "__main__":
    main()
