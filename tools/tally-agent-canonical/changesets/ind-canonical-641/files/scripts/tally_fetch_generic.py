# C:\tally-agent\scripts\tally_fetch_generic.py
import os
import re
import time
import html
from io import BytesIO
from pathlib import Path
from datetime import datetime, timedelta
import gzip
import requests

from .common import log, TALLY_URL, supa, RAW_BUCKET
from .tally_source_validate import (
    TallySourceValidationError,
    resolve_report_profile,
    require_valid_tally_source,
)

# -------------------- token normalization helpers --------------------
def _today_ymd():
    return datetime.now().strftime("%Y%m%d")

class TokenResolutionError(ValueError):
    """Deterministic request-token defect (conflict, malformed date, unresolved placeholder).

    A ValueError subclass so the agent classifies it as non-retryable. Raised BEFORE any POST to Tally.
    """


_PLACEHOLDER_RE = re.compile(r"\{\{\s*([A-Za-z0-9_]+)\s*\}\}")
_YMD_RE = re.compile(r"^\d{8}$")


def _check_ymd(name: str, value: str) -> str:
    v = str(value).strip()
    if not _YMD_RE.match(v):
        raise TokenResolutionError(f"TOKEN_INVALID_DATE: {name}={value!r} is not YYYYMMDD")
    try:
        datetime.strptime(v, "%Y%m%d")
    except ValueError as e:
        raise TokenResolutionError(f"TOKEN_INVALID_DATE: {name}={value!r} is not a calendar date") from e
    return v


def _present(t: dict, key: str) -> bool:
    return key in t and t[key] is not None and str(t[key]).strip() != ""


def _resolve_end_alias(t: dict) -> str | None:
    """TO and TODAY are two spellings of ONE value: the requested period end (inclusive).

    Both supplied and different -> conflict. Neither supplied -> None (caller decides).
    """
    if _present(t, "TO") and _present(t, "TODAY"):
        a, b = str(t["TO"]).strip(), str(t["TODAY"]).strip()
        if a != b:
            raise TokenResolutionError(f"TOKEN_CONFLICT: TO={a} and TODAY={b} differ; they name the same end date")
    if _present(t, "TODAY"):
        return _check_ymd("TODAY", t["TODAY"])
    if _present(t, "TO"):
        return _check_ymd("TO", t["TO"])
    return None


def _normalize_tokens(tok: dict | None) -> dict:
    """Return tokens where FROM, TODAY and TO are all present; TODAY == TO == the requested end.

    Legacy templates use {{TO}}, others {{TODAY}}; both now render the same end. A historical request
    (explicit FROM before today) without an explicit end is refused instead of silently using today.
    """
    t = dict(tok or {})
    end = _resolve_end_alias(t)
    if end is None:
        if _present(t, "FROM") and _check_ymd("FROM", t["FROM"]) < _today_ymd():
            raise TokenResolutionError(
                "TOKEN_MISSING_END: FROM is a past date but neither TO nor TODAY was supplied; "
                "refusing to default the end of a historical request to today"
            )
        end = _today_ymd()
    if not _present(t, "FROM"):
        t["FROM"] = end
    t["FROM"] = _check_ymd("FROM", t["FROM"])
    if t["FROM"] > end:
        raise TokenResolutionError(f"TOKEN_RANGE: FROM={t['FROM']} is after the end {end}")
    t["TODAY"] = end
    t["TO"] = end
    return t

# -------------------- configuration --------------------
# Portable repo root: <repo>/scripts/this_file.py -> <repo>
REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_TEMPLATE_DIR = REPO_ROOT / "config" / "requests"
_template_override = os.environ.get("TALLY_TEMPLATE_DIR")
TEMPLATE_DIR = (
    Path(_template_override)
    if _template_override and _template_override.strip()
    else DEFAULT_TEMPLATE_DIR
)

DEFAULT_CONNECT_TIMEOUT = 10          # seconds
DEFAULT_READ_TIMEOUT    = 600         # Tally can be slow
MAX_FETCH_RETRIES       = 3
BACKOFF_SECONDS         = 20

# NEW: chunking defaults
ALWAYS_CHUNK            = True   # <— set True to *always* chunk IK & OK (recommended)
DEFAULT_CHUNK_DAYS      = 31     # start with month-sized windows
MIN_CHUNK_DAYS          = 1      # fallback to daily if needed
ENABLE_GZIP_UPLOAD      = True   # upload as .xml.gz to reduce size
# -------------------------------------------------------


class LocalTemplateUnavailableError(Exception):
    """Local request template missing — deployment/config prerequisite, not a Tally failure."""

    def __init__(self, request_path: str, template_name: str, canonical_path: Path):
        self.request_path = request_path
        self.template_name = template_name
        self.canonical_path = Path(canonical_path)
        super().__init__(
            "WAITING_ON_LOCAL_TEMPLATE: "
            f"request_path={request_path!r} name={template_name!r} "
            f"canonical_checked={self.canonical_path}"
        )


# -------------------- internal helpers --------------------
def _template_basename(request_path: str) -> str:
    name = Path(request_path).name
    if not name.lower().endswith(".xml"):
        name += ".xml"
    return name


def _resolve_template_path(request_path: str) -> Path:
    """
    Canonical template resolver.

    Precedence:
      1) Supplied path if it exists locally (absolute, relative, or UNC).
      2) Basename under TEMPLATE_DIR (<repo>/config/requests, or TALLY_TEMPLATE_DIR).
      3) LocalTemplateUnavailableError — never falls back to any legacy hard-coded template root.
    """
    if not request_path:
        raise LocalTemplateUnavailableError(
            request_path="",
            template_name="",
            canonical_path=TEMPLATE_DIR,
        )

    p = Path(request_path)

    # A) Honor any supplied path that exists as a local file
    if p.exists() and p.is_file():
        return p

    # B) Basename remap into the active agent's canonical template root
    name = _template_basename(request_path)
    template_path = TEMPLATE_DIR / name
    if template_path.exists() and template_path.is_file():
        return template_path

    # C) Missing everywhere — local prerequisite, not an execution failure
    raise LocalTemplateUnavailableError(
        request_path=str(request_path),
        template_name=name,
        canonical_path=template_path,
    )


def inject_tokens(xml_text: str, tokens: dict | None = None) -> str:
    """Render {{NAME}} placeholders. {{TO}} and {{TODAY}} render the same requested end date.

    Any placeholder left without a value raises TokenResolutionError (never posted to Tally).
    """
    tokens = dict(tokens or {})
    end = _resolve_end_alias(tokens)
    if end is not None:
        tokens["TODAY"] = end
        tokens["TO"] = end
    elif _PLACEHOLDER_RE.search(xml_text) and any(
        n in ("TO", "TODAY") for n in _PLACEHOLDER_RE.findall(xml_text)
    ):
        # Direct callers without a normalized end: only an unrequested "now" report may default to today.
        tokens["TODAY"] = tokens["TO"] = _today_ymd()

    wanted = set(_PLACEHOLDER_RE.findall(xml_text))
    missing = sorted(n for n in wanted if not _present(tokens, n))
    if missing:
        raise TokenResolutionError(
            "TOKEN_UNRESOLVED: template placeholder(s) without a value: " + ", ".join("{{%s}}" % m for m in missing)
        )

    # XML-escape values to avoid invalid XML if names contain &, <, >
    safe = {k: html.escape(str(v), quote=True) for k, v in tokens.items()}
    return _PLACEHOLDER_RE.sub(lambda m: safe[m.group(1)], xml_text)


def _ymd(s: str) -> datetime:
    # '20250401' -> datetime(2025,4,1)
    return datetime.strptime(s, "%Y%m%d")


def _ymd_str(d: datetime) -> str:
    return d.strftime("%Y%m%d")


def _date_chunks(start_ymd: str, end_ymd: str, days: int):
    """Yield (chunk_start_ymd, chunk_end_ymd) inclusive ranges."""
    start = _ymd(start_ymd)
    end   = _ymd(end_ymd)
    cur = start
    while cur <= end:
        nxt = min(cur + timedelta(days=days-1), end)
        yield _ymd_str(cur), _ymd_str(nxt)
        cur = nxt + timedelta(days=1)


class PayloadTooLarge(Exception):
    """Raised when Supabase Storage returns/indicates a 413."""
    pass


def _upload_raw_bytes(save_key: str, data: bytes, content_type: str, content_encoding: str | None = None):
    key = (save_key or "").lstrip("/")
    if not key:
        raise ValueError("Empty save_key for upload")
    sb = supa()
    file_options = {"content-type": content_type, "upsert": "true"}
    if content_encoding:
        file_options["content-encoding"] = content_encoding
    try:
        sb.storage.from_(RAW_BUCKET).upload(path=key, file=data, file_options=file_options)
    except Exception as e:
        # Normalize 413 detection (client packages vary):
        msg = str(e).lower()
        if "413" in msg or "payload too large" in msg:
            raise PayloadTooLarge("Supabase Storage: Payload too large") from e
        raise


def upload_raw(save_key: str, xml_text: str, gzip_enabled: bool = ENABLE_GZIP_UPLOAD) -> str:
    """
    Uploads raw XML (optionally gzipped). If gzipped, ensures .xml.gz suffix.
    """
    if gzip_enabled:
        buf = BytesIO()
        with gzip.GzipFile(fileobj=buf, mode="wb") as gz:
            gz.write(xml_text.encode("utf-8"))
        data = buf.getvalue()
        out_key = save_key
        if not out_key.endswith(".xml.gz"):
            # Ensure nice suffix even if caller passed .xml
            out_key = out_key[:-4] + ".xml.gz" if out_key.endswith(".xml") else (out_key + ".xml.gz")
        _upload_raw_bytes(out_key, data, "application/gzip", content_encoding="gzip")
        return out_key
    else:
        _upload_raw_bytes(save_key, xml_text.encode("utf-8"), "application/xml", None)
        return save_key


# -------------------- public API (chunked by default) --------------------
def _fetch_one_payload(
    template_xml: str,
    payload_tokens: dict,
    *,
    report_profile: str | None = None,
) -> str:
    """
    Posts to TALLY_URL and returns response text, with retries.
    Body must pass shared Tally source validation before return.
    """
    # Render once, BEFORE any POST: an unresolved/conflicting token is a deterministic defect, not a retryable error.
    payload = inject_tokens(template_xml, payload_tokens).encode("utf-8")
    last_err = None
    for attempt in range(1, MAX_FETCH_RETRIES + 1):
        try:
            r = requests.post(
                TALLY_URL,
                data=payload,
                headers={"Content-Type": "application/xml"},
                timeout=(DEFAULT_CONNECT_TIMEOUT, DEFAULT_READ_TIMEOUT),  # (connect, read)
            )
            r.raise_for_status()
            body = r.content
            profile = report_profile or "generic_export"
            require_valid_tally_source(body, report_profile=profile)
            return body.decode("utf-8", "replace")
        except TallySourceValidationError as e:
            last_err = e
            log(f"Tally POST attempt {attempt}/{MAX_FETCH_RETRIES} source invalid: {e}")
            if not e.retryable:
                raise
            if attempt < MAX_FETCH_RETRIES:
                time.sleep(BACKOFF_SECONDS)
        except Exception as e:
            last_err = e
            log(f"Tally POST attempt {attempt}/{MAX_FETCH_RETRIES} failed: {e}")
            if attempt < MAX_FETCH_RETRIES:
                time.sleep(BACKOFF_SECONDS)
    raise last_err


def _chunked_fetch_and_upload(
    request_path: str,
    save_key_prefix: str,
    tokens: dict,
    initial_window_days: int = DEFAULT_CHUNK_DAYS,
    min_window_days: int = MIN_CHUNK_DAYS,
    gzip_enabled: bool = ENABLE_GZIP_UPLOAD,
):
    """
    Split [FROM..TODAY] into chunks. If a chunk upload hits 413, shrink window and retry.
    Stores multiple objects with suffix _FROM_TO.xml(.gz)
    """
    tokens = _normalize_tokens(tokens)
    if not tokens or "FROM" not in tokens or "TODAY" not in tokens:
        raise ValueError("tokens must include FROM and TODAY in YYYYMMDD")

    overall_from = tokens["FROM"]
    overall_to   = tokens["TODAY"]
    window = initial_window_days

    template_path = _resolve_template_path(request_path)
    log(f"FETCH_XML CHUNKED using template: {template_path}")
    report_profile = resolve_report_profile(str(template_path), request_path)

    with open(template_path, "r", encoding="utf-8") as f:
        template_xml = f.read()

    while True:
        saw_413 = False
        for chunk_from, chunk_to in _date_chunks(overall_from, overall_to, window):
            chunk_tokens = dict(tokens)
            chunk_tokens["FROM"]  = chunk_from
            chunk_tokens["TODAY"] = chunk_to  # Tally inclusive end; each chunk renders its OWN end
            chunk_tokens["TO"]    = chunk_to

            # Fetch + validate XML for this chunk (no upload on invalid body)
            xml_text = _fetch_one_payload(
                template_xml, chunk_tokens, report_profile=report_profile
            )

            # Build deterministic storage key:
            # If user passed ".../file.xml" or ".../file", normalize to ".../file_FROM_TO.xml"
            base = save_key_prefix.rstrip("/")
            if base.endswith(".xml") or base.endswith(".xml.gz"):
                base = base.rsplit(".", 1)[0]
            out_key = f"{base}_{chunk_from}_{chunk_to}.xml"

            try:
                written_key = upload_raw(out_key, xml_text, gzip_enabled=gzip_enabled)
                log(f"Uploaded chunk {chunk_from}..{chunk_to} to {RAW_BUCKET}/{written_key}")
            except PayloadTooLarge:
                log(f"Chunk {chunk_from}..{chunk_to} => 413 (Payload too large). Will shrink window.")
                saw_413 = True
                break  # break chunk loop to reduce window and retry

        if not saw_413:
            # Completed all chunks at this window size
            return

        # Shrink window and retry all chunks
        if window <= min_window_days:
            raise PayloadTooLarge(f"Even {min_window_days}-day chunks exceed Storage size limit. Narrow VOUCHERTYPENAME or date range.")
        window = max(min_window_days, window // 2)
        log(f"Shrinking window to {window} days due to 413; retrying remaining range.")


def fetch_and_upload(
    request_path: str,
    save_key: str,
    tokens: dict | None = None,
):
    """
    Backward-compatible function name kept for existing callers.
    With ALWAYS_CHUNK=True, it delegates to chunked mode automatically.
    """
    tokens = tokens or {}
    tokens = _normalize_tokens(tokens)
    if ALWAYS_CHUNK:
        # Convert 'save_key' to a prefix; drop extension so we can append _FROM_TO.xml
        prefix = save_key
        if prefix.endswith(".xml") or prefix.endswith(".xml.gz"):
            prefix = prefix.rsplit(".", 1)[0]
        return _chunked_fetch_and_upload(
            request_path=request_path,
            save_key_prefix=prefix,
            tokens=tokens,
            initial_window_days=DEFAULT_CHUNK_DAYS,
            min_window_days=MIN_CHUNK_DAYS,
            gzip_enabled=ENABLE_GZIP_UPLOAD,
        )

    # ---- Non-chunked (kept only for completeness; normally not used) ----
    template_path = _resolve_template_path(request_path)
    log(f"FETCH_XML using template: {template_path}")
    report_profile = resolve_report_profile(str(template_path), request_path)

    with open(template_path, "r", encoding="utf-8") as f:
        payload_template = f.read()

    payload = inject_tokens(payload_template, tokens).encode("utf-8")  # fail before any POST
    last_err = None
    for attempt in range(1, MAX_FETCH_RETRIES + 1):
        try:
            r = requests.post(
                TALLY_URL,
                data=payload,
                headers={"Content-Type": "application/xml"},
                timeout=(DEFAULT_CONNECT_TIMEOUT, DEFAULT_READ_TIMEOUT),
            )
            r.raise_for_status()
            require_valid_tally_source(r.content, report_profile=report_profile)
            upload_raw(save_key, r.text, gzip_enabled=ENABLE_GZIP_UPLOAD)
            log(f"FETCH_XML uploaded to {RAW_BUCKET}/{(save_key or '').lstrip('/')}")
            return
        except TallySourceValidationError as e:
            last_err = e
            log(f"FETCH_XML attempt {attempt}/{MAX_FETCH_RETRIES} source invalid: {e}")
            if not e.retryable:
                raise
            if attempt < MAX_FETCH_RETRIES:
                time.sleep(BACKOFF_SECONDS)
        except Exception as e:
            last_err = e
            log(f"FETCH_XML attempt {attempt}/{MAX_FETCH_RETRIES} failed: {e}")
            if attempt < MAX_FETCH_RETRIES:
                time.sleep(BACKOFF_SECONDS)
    raise last_err