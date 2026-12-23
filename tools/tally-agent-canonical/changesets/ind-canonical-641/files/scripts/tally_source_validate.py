# scripts/tally_source_validate.py
"""
Shared Tally response validation boundary.

Transport success is not business-source success. Validate before promoting
bytes to canonical local/Storage locations or allowing parse/upsert.
"""
from __future__ import annotations

import hashlib
import io
import re
from dataclasses import dataclass
from typing import BinaryIO, Optional

from lxml import etree

# Confirmed outage fingerprint (Aug 2026 incident). Fast signature only — not a min-size rule.
KNOWN_OUTAGE_SIZE_BYTES = 234
KNOWN_OUTAGE_SHA256 = (
    "4f76840aa1ed0389d125f2fd7f92b3f11d8cf3e046adda37b4d7b745d1cbd093"
)
KNOWN_OUTAGE_CODE = "KNOWN_TALLY_234_BYTE_OUTAGE_PAYLOAD"

# Report profiles (from config/requests + parsers)
PROFILE_VOUCHER_REGISTER = "voucher_register"
PROFILE_STOCK_DSP = "stock_dsp"
PROFILE_GROUP_OUTSTANDING = "group_outstanding"
PROFILE_GROUP_SUMMARY_DSP = "group_summary_dsp"
PROFILE_GENERIC_EXPORT = "generic_export"
# IND (#641): sources that MUST carry items / periods. An empty envelope is a failed fetch, never a valid zero-row success.
PROFILE_IND_STOCK_DSP = "ind_stock_dsp"
PROFILE_IND_MONTHLY_DSP = "ind_monthly_dsp"

_VALID_PROFILES = frozenset(
    {
        PROFILE_VOUCHER_REGISTER,
        PROFILE_STOCK_DSP,
        PROFILE_GROUP_OUTSTANDING,
        PROFILE_GROUP_SUMMARY_DSP,
        PROFILE_GENERIC_EXPORT,
        PROFILE_IND_STOCK_DSP,
        PROFILE_IND_MONTHLY_DSP,
    }
)

_HTML_HINT = re.compile(rb"<!DOCTYPE\s+html|<html[\s>]", re.I)

# Same light Tally quirks sanitization used by VREG parsers (not recover=True).
_BAD_CTRL = re.compile(r"([^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD])")
_BAD_NUMREF = re.compile(r"&#(?:[0-8]|1\d|2\d|3[0-1]);")
_BAD_AMP = re.compile(r"&(?!(?:amp;|lt;|gt;|apos;|quot;|#\d+;))")


def sanitize_tally_xml_bytes(b: bytes) -> bytes:
    """Strip illegal XML 1.0 controls / bad numeric refs / bare ampersands for parse."""
    s = b.decode("utf-8", "replace")
    s = _BAD_CTRL.sub("", s)
    s = _BAD_NUMREF.sub("", s)
    s = _BAD_AMP.sub("&amp;", s)
    return s.encode("utf-8")


@dataclass(frozen=True)
class TallySourceValidationResult:
    outcome: str
    code: str
    retryable: bool
    parsing_allowed: bool
    authoritative_persistence_allowed: bool
    source_size_bytes: int
    source_hash: str
    detail: str = ""

    @property
    def ok(self) -> bool:
        return self.outcome in ("SUCCESS", "SUCCESS_ZERO_ROWS_CONFIRMED")


class TallySourceValidationError(Exception):
    """Raised when a Tally body fails semantic source validation."""

    def __init__(self, result: TallySourceValidationResult):
        self.result = result
        super().__init__(self._format_message(result))

    @staticmethod
    def _format_message(result: TallySourceValidationResult) -> str:
        prefix = {
            "SOURCE_ERROR_RESPONSE": "TALLY_SOURCE_ERROR_RESPONSE",
            "MALFORMED_XML": "TALLY_MALFORMED_XML",
            "EXPECTED_REPORT_MISSING": "TALLY_EXPECTED_REPORT_MISSING",
            "INVALID_SOURCE": "TALLY_INVALID_SOURCE",
        }.get(result.outcome, "TALLY_SOURCE_VALIDATION_FAILED")
        code_part = f" [{result.code}]" if result.code else ""
        detail = result.detail or result.outcome
        return f"{prefix}{code_part}: {detail}"

    @property
    def retryable(self) -> bool:
        return bool(self.result.retryable)

    @property
    def outcome(self) -> str:
        return self.result.outcome

    @property
    def code(self) -> str:
        return self.result.code


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def is_known_outage_fingerprint(body: bytes) -> bool:
    return (
        len(body) == KNOWN_OUTAGE_SIZE_BYTES
        and sha256_hex(body) == KNOWN_OUTAGE_SHA256
    )


def resolve_report_profile(request_path: str | None = None, report_hint: str | None = None) -> str:
    """Map FETCH_XML template / hint to a validation profile."""
    blob = f"{request_path or ''} {report_hint or ''}".lower()
    # IND templates are matched first and by exact template stem so no other report changes profile.
    if any(x in blob for x in ("ind_stock_and_rate_request", "fuel_items_stock_and_rate_request")):
        return PROFILE_IND_STOCK_DSP
    if "item_monthly_summary_request" in blob:
        return PROFILE_IND_MONTHLY_DSP
    if any(
        x in blob
        for x in (
            "voucher_register",
            "vreg",
            "daily_stock_transfer",
            "stock_transfer",
        )
    ):
        return PROFILE_VOUCHER_REGISTER
    if any(
        x in blob
        for x in (
            "godownsummary",
            "godown_summary",
            "rm_stock",
            "plm_stock",
            "fuel",
            "consumables_stock",
            "stock_summary",
            "stock_and_rate",
        )
    ):
        return PROFILE_STOCK_DSP
    if "outstanding" in blob or "group_outstanding" in blob:
        return PROFILE_GROUP_OUTSTANDING
    if any(
        x in blob
        for x in (
            "direct_expenses",
            "indirect_expenses",
            "monthly_group",
            "expenses",
            "capital_accounts",
            "duties_and_taxes",
            "secured_loans",
            "unsecured_loans",
        )
    ):
        return PROFILE_GROUP_SUMMARY_DSP
    return PROFILE_GENERIC_EXPORT


def _lineerror_detail(text: str) -> str:
    """Prefix preserved; sanitized, truncated Tally message appended."""
    snippet = re.sub(r"[\x00-\x1f]+", " ", text or "").strip()[:240]
    base = "Tally response contains non-empty LINEERROR"
    return f"{base}: {snippet}" if snippet else base


def _fail(
    *,
    outcome: str,
    code: str,
    retryable: bool,
    size: int,
    digest: str,
    detail: str,
) -> TallySourceValidationResult:
    return TallySourceValidationResult(
        outcome=outcome,
        code=code,
        retryable=retryable,
        parsing_allowed=False,
        authoritative_persistence_allowed=False,
        source_size_bytes=size,
        source_hash=digest,
        detail=detail,
    )


def _ok(
    *,
    outcome: str,
    code: str,
    size: int,
    digest: str,
    detail: str = "",
) -> TallySourceValidationResult:
    return TallySourceValidationResult(
        outcome=outcome,
        code=code,
        retryable=False,
        parsing_allowed=True,
        authoritative_persistence_allowed=True,
        source_size_bytes=size,
        source_hash=digest,
        detail=detail,
    )


def _local_name(tag) -> str:
    if not isinstance(tag, str):
        return str(tag)
    if "}" in tag:
        return tag.rsplit("}", 1)[-1]
    return tag


def _stream_validate(body: bytes, profile: str) -> TallySourceValidationResult:
    """Strict streaming validation (no recover=True). Memory-bounded for large VREG."""
    size = len(body)
    digest = sha256_hex(body)

    if size == 0 or not body.strip():
        return _fail(
            outcome="INVALID_SOURCE",
            code="EMPTY_BODY",
            retryable=False,
            size=size,
            digest=digest,
            detail="empty or whitespace-only Tally response body",
        )

    if _HTML_HINT.search(body[:2048]) or body.lstrip().lower().startswith(b"<html"):
        return _fail(
            outcome="INVALID_SOURCE",
            code="HTML_OR_PROXY_BODY",
            retryable=True,
            size=size,
            digest=digest,
            detail="response looks like HTML/proxy error page, not Tally XML",
        )

    if is_known_outage_fingerprint(body):
        return _fail(
            outcome="SOURCE_ERROR_RESPONSE",
            code=KNOWN_OUTAGE_CODE,
            retryable=True,
            size=size,
            digest=digest,
            detail=(
                "rejected known 234-byte Tally outage payload; "
                "downstream processing is blocked until a valid source is fetched"
            ),
        )

    # Hash/fingerprint use raw bytes; parse uses lightly sanitized copy (Tally quirks).
    parse_body = sanitize_tally_xml_bytes(body)

    # Streaming parse state
    header_status: Optional[str] = None
    in_header = False
    header_depth = 0
    saw_envelope = False
    saw_body = False
    saw_data = False
    saw_tallymessage = False
    voucher_count = 0
    dspaccname_count = 0
    billfixed_count = 0
    dispname_count = 0
    stkcl_count = 0
    period_count = 0
    nonempty_lineerror = False
    lineerror_text = ""
    errors_failure = False
    status_list_failure = False

    try:
        ctx = etree.iterparse(
            io.BytesIO(parse_body),
            events=("start", "end"),
            huge_tree=True,
            recover=False,
        )
        for event, elem in ctx:
            name = _local_name(elem.tag)

            if event == "start":
                if name == "ENVELOPE":
                    saw_envelope = True
                elif name == "HEADER" and header_depth == 0:
                    # Only treat top-level-ish HEADER under ENVELOPE; track nesting
                    in_header = True
                    header_depth = 1
                elif in_header and name == "HEADER":
                    header_depth += 1
                elif name == "BODY":
                    saw_body = True
                elif name == "DATA":
                    saw_data = True
                elif name == "TALLYMESSAGE":
                    saw_tallymessage = True
                continue

            # end events
            if name == "HEADER":
                if in_header:
                    header_depth -= 1
                    if header_depth <= 0:
                        in_header = False
                        header_depth = 0
                elem.clear()
                continue

            if in_header and name == "STATUS" and header_status is None:
                # HEADER/STATUS only — voucher-level STATUS appears outside HEADER
                header_status = (elem.text or "").strip()

            if name == "LINEERROR":
                text = (elem.text or "").strip()
                if text:
                    nonempty_lineerror = True
                    lineerror_text = lineerror_text or text

            if name == "ERRORS":
                text = (elem.text or "").strip()
                if text.isdigit() and int(text) > 0:
                    errors_failure = True

            if name == "STATUS.LIST":
                # Positive failure: nested STATUS == 0 or explicit failure text
                for child in elem.iter():
                    cname = _local_name(child.tag)
                    if cname == "STATUS":
                        st = (child.text or "").strip()
                        if st == "0" or st.upper() == "FAILURE":
                            status_list_failure = True
                    if cname in ("DESC", "DESCRIPTION", "MESSAGE"):
                        msg = (child.text or "").strip()
                        if msg and header_status == "0":
                            status_list_failure = True

            if name == "VOUCHER":
                voucher_count += 1
            elif name == "DSPACCNAME":
                dspaccname_count += 1
            elif name == "BILLFIXED":
                billfixed_count += 1
            elif name == "DSPDISPNAME":
                if (elem.text or "").strip():
                    dispname_count += 1
            elif name == "DSPSTKCL":
                stkcl_count += 1
            elif name == "DSPPERIOD":
                period_count += 1

            # Free memory aggressively for large trees
            elem.clear()
            while elem.getprevious() is not None:
                del elem.getparent()[0]

    except etree.XMLSyntaxError as e:
        return _fail(
            outcome="MALFORMED_XML",
            code="XML_SYNTAX_ERROR",
            retryable=False,
            size=size,
            digest=digest,
            detail=f"malformed XML: {e}",
        )
    except Exception as e:
        return _fail(
            outcome="MALFORMED_XML",
            code="XML_PARSE_ERROR",
            retryable=False,
            size=size,
            digest=digest,
            detail=f"XML parse failed: {e}",
        )

    if nonempty_lineerror:
        return _fail(
            outcome="SOURCE_ERROR_RESPONSE",
            code="TALLY_LINEERROR",
            retryable=True,
            size=size,
            digest=digest,
            detail=_lineerror_detail(lineerror_text),
        )

    if header_status == "0":
        return _fail(
            outcome="SOURCE_ERROR_RESPONSE",
            code="TALLY_HEADER_STATUS_FAILURE",
            retryable=True,
            size=size,
            digest=digest,
            detail="Tally HEADER/STATUS=0 (failure)",
        )

    if errors_failure:
        return _fail(
            outcome="SOURCE_ERROR_RESPONSE",
            code="TALLY_ERRORS_NONEMPTY",
            retryable=True,
            size=size,
            digest=digest,
            detail="Tally ERRORS count indicates failure",
        )

    if status_list_failure:
        return _fail(
            outcome="SOURCE_ERROR_RESPONSE",
            code="TALLY_STATUS_LIST_FAILURE",
            retryable=True,
            size=size,
            digest=digest,
            detail="Tally STATUS.LIST indicates failure",
        )

    # Profile-specific structural expectations
    if profile == PROFILE_VOUCHER_REGISTER:
        # Healthy exports use ENVELOPE + HEADER/STATUS=1 + BODY/DATA (+ TALLYMESSAGE/VOUCHER)
        if not saw_envelope and voucher_count == 0 and not saw_data and not saw_tallymessage:
            return _fail(
                outcome="EXPECTED_REPORT_MISSING",
                code="MISSING_VREG_STRUCTURE",
                retryable=False,
                size=size,
                digest=digest,
                detail="response is not a Voucher Register structure",
            )
        if saw_envelope and header_status not in (None, "1"):
            return _fail(
                outcome="SOURCE_ERROR_RESPONSE",
                code="TALLY_HEADER_STATUS_UNEXPECTED",
                retryable=True,
                size=size,
                digest=digest,
                detail=f"unexpected HEADER/STATUS={header_status!r}",
            )
        if saw_envelope and not saw_body:
            return _fail(
                outcome="EXPECTED_REPORT_MISSING",
                code="MISSING_BODY",
                retryable=False,
                size=size,
                digest=digest,
                detail="Voucher Register response missing BODY",
            )
        if saw_envelope and not saw_data and not saw_tallymessage:
            return _fail(
                outcome="EXPECTED_REPORT_MISSING",
                code="MISSING_DATA_CONTAINER",
                retryable=False,
                size=size,
                digest=digest,
                detail="Voucher Register response missing DATA/TALLYMESSAGE container",
            )
        if voucher_count == 0:
            return _ok(
                outcome="SUCCESS_ZERO_ROWS_CONFIRMED",
                code="VALID_EMPTY_VOUCHER_REGISTER",
                size=size,
                digest=digest,
                detail="structurally valid Voucher Register with zero VOUCHER nodes",
            )
        return _ok(
            outcome="SUCCESS",
            code="VALID_VOUCHER_REGISTER",
            size=size,
            digest=digest,
            detail=f"valid Voucher Register vouchers={voucher_count}",
        )

    if profile == PROFILE_STOCK_DSP:
        if saw_envelope and header_status == "0":
            # already handled above; keep for clarity
            pass
        if dspaccname_count == 0:
            return _ok(
                outcome="SUCCESS_ZERO_ROWS_CONFIRMED",
                code="VALID_EMPTY_STOCK_DSP",
                size=size,
                digest=digest,
                detail="structurally valid stock/DSP response with zero DSPACCNAME nodes",
            )
        return _ok(
            outcome="SUCCESS",
            code="VALID_STOCK_DSP",
            size=size,
            digest=digest,
            detail=f"valid stock/DSP items={dspaccname_count}",
        )

    if profile == PROFILE_GROUP_OUTSTANDING:
        if billfixed_count == 0:
            return _ok(
                outcome="SUCCESS_ZERO_ROWS_CONFIRMED",
                code="VALID_EMPTY_GROUP_OUTSTANDING",
                size=size,
                digest=digest,
                detail="structurally valid group outstanding with zero BILLFIXED nodes",
            )
        return _ok(
            outcome="SUCCESS",
            code="VALID_GROUP_OUTSTANDING",
            size=size,
            digest=digest,
            detail=f"valid group outstanding bills={billfixed_count}",
        )

    if profile == PROFILE_GROUP_SUMMARY_DSP:
        if dspaccname_count == 0:
            return _ok(
                outcome="SUCCESS_ZERO_ROWS_CONFIRMED",
                code="VALID_EMPTY_GROUP_SUMMARY",
                size=size,
                digest=digest,
                detail="structurally valid group summary with zero DSPACCNAME nodes",
            )
        return _ok(
            outcome="SUCCESS",
            code="VALID_GROUP_SUMMARY",
            size=size,
            digest=digest,
            detail=f"valid group summary heads={dspaccname_count}",
        )

    if profile == PROFILE_IND_STOCK_DSP:
        # Expected-nonempty source: named items AND closing-position structure. An explicit zero-quantity item
        # still has a closing structure and passes; a bare/emptied envelope does not.
        if dspaccname_count == 0 or dispname_count == 0 or stkcl_count == 0:
            return _fail(
                outcome="EXPECTED_REPORT_MISSING",
                code="EMPTY_IND_STOCK_REPORT",
                retryable=True,
                size=size,
                digest=digest,
                detail=(
                    "IND stock report carries no recognisable items with closing stock "
                    f"(DSPACCNAME={dspaccname_count}, named={dispname_count}, DSPSTKCL={stkcl_count})"
                ),
            )
        return _ok(
            outcome="SUCCESS",
            code="VALID_IND_STOCK_DSP",
            size=size,
            digest=digest,
            detail=f"valid IND stock items={dspaccname_count} closing_blocks={stkcl_count}",
        )

    if profile == PROFILE_IND_MONTHLY_DSP:
        if period_count == 0:
            return _fail(
                outcome="EXPECTED_REPORT_MISSING",
                code="EMPTY_IND_MONTHLY_REPORT",
                retryable=True,
                size=size,
                digest=digest,
                detail="IND monthly summary carries no DSPPERIOD months",
            )
        return _ok(
            outcome="SUCCESS",
            code="VALID_IND_MONTHLY_DSP",
            size=size,
            digest=digest,
            detail=f"valid IND monthly periods={period_count}",
        )

    # generic_export: core checks only
    return _ok(
        outcome="SUCCESS",
        code="VALID_GENERIC_EXPORT",
        size=size,
        digest=digest,
        detail="passed core Tally source validation",
    )


def validate_tally_source(
    body: bytes,
    *,
    report_profile: str = PROFILE_GENERIC_EXPORT,
    raise_on_error: bool = False,
) -> TallySourceValidationResult:
    """
    Validate a Tally response body.

    Does not answer current-run provenance — only structural/semantic validity.
    """
    profile = report_profile if report_profile in _VALID_PROFILES else PROFILE_GENERIC_EXPORT
    if body is None:
        body = b""
    if not isinstance(body, (bytes, bytearray)):
        body = str(body).encode("utf-8", "replace")
    else:
        body = bytes(body)

    result = _stream_validate(body, profile)
    if raise_on_error and not result.ok:
        raise TallySourceValidationError(result)
    return result


def require_valid_tally_source(
    body: bytes,
    *,
    report_profile: str = PROFILE_GENERIC_EXPORT,
) -> TallySourceValidationResult:
    """Validate and raise TallySourceValidationError on failure."""
    return validate_tally_source(body, report_profile=report_profile, raise_on_error=True)


def atomic_write_bytes(path, data: bytes) -> None:
    """Write bytes via temp file + replace (Windows-compatible)."""
    from pathlib import Path

    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(p)
