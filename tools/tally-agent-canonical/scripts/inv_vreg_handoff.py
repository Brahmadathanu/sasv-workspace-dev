"""Staged producer/consumer protocol for a validated Tally Voucher Register export."""

from dataclasses import asdict, dataclass
from datetime import date, datetime
from hashlib import sha256
import json
import os
from pathlib import Path
from uuid import UUID
import tempfile


PROFILE = "whole_day_voucher_register"
MAX_XML_BYTES = 150 * 1024 * 1024


@dataclass(frozen=True)
class ExportIdentity:
    company: str
    reporting_date: date
    producer_job: str

    def key(self):
        if not self.company.strip() or not self.producer_job.strip():
            raise ValueError("The exact company and producer job are required")
        return sha256(
            json.dumps(
                [self.company, self.reporting_date.isoformat(), self.producer_job],
                ensure_ascii=False,
            ).encode("utf-8")
        ).hexdigest()


def _atomic_write(target, contents):
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as handle:
        temp_path = Path(handle.name)
        try:
            handle.write(contents)
            handle.flush()
            os.fsync(handle.fileno())
            handle.close()
            os.replace(temp_path, target)
        finally:
            temp_path.unlink(missing_ok=True)


def publish_validated_xml(root, identity, payload, completed_at):
    """Call only after the exact company/day request and profile validation succeed."""
    if completed_at.utcoffset() is None or not (0 < len(payload) <= MAX_XML_BYTES):
        raise ValueError("A time-stamped validated export of bounded size is required")
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    key = identity.key()
    digest = sha256(payload).hexdigest()
    manifest = {
        **asdict(identity),
        "reporting_date": identity.reporting_date.isoformat(),
        "completed_at": completed_at.isoformat(),
        "profile": PROFILE,
        "sha256": digest,
        "size_bytes": len(payload),
    }
    # The producing job has already published the validated XML at the legacy path.
    _atomic_write(root / f"{key}.json", json.dumps(manifest).encode("utf-8"))


def read_verified_xml(root, identity, legacy_path, earliest_completion, latest_completion):
    """Consume only the fresh artefact produced by the expected successful queue job."""
    if earliest_completion.utcoffset() is None or latest_completion.utcoffset() is None:
        raise ValueError("The expected producing run needs timezone-aware bounds")
    root = Path(root)
    key = identity.key()
    marker = root / f"{key}.json"
    with marker.open("rb") as handle:
        manifest = json.loads(handle.read(4096))
    completed_at = datetime.fromisoformat(manifest["completed_at"])
    size_bytes = manifest["size_bytes"]
    digest = manifest["sha256"]
    if (
        manifest["company"] != identity.company
        or manifest["reporting_date"] != identity.reporting_date.isoformat()
        or manifest["producer_job"] != identity.producer_job
        or manifest["profile"] != PROFILE
        or completed_at.utcoffset() is None
        or not earliest_completion <= completed_at <= latest_completion
        or not isinstance(size_bytes, int)
        or not 0 < size_bytes <= MAX_XML_BYTES
        or not isinstance(digest, str)
        or len(digest) != 64
        or any(character not in "0123456789abcdef" for character in digest)
    ):
        raise ValueError("The manifest does not prove the expected validated export")
    # The caller derives the legacy path locally from the expected reporting date.
    with Path(legacy_path).open("rb") as handle:
        payload = handle.read(size_bytes + 1)
    if len(payload) != size_bytes or sha256(payload).hexdigest() != digest:
        raise ValueError("The cached export does not match its validated digest and size")
    return payload


def read_completed_producer_export(db, root, legacy_directory, company, reporting_date, producer_job, reusable_after):
    """Bind the manifest to the exact completed forced-refresh legacy queue job."""
    producer_job = str(UUID(producer_job))
    identity = ExportIdentity(company, date.fromisoformat(reporting_date), producer_job)
    rows = (
        db.table("etl_jobs")
        .select("id,job_type,status,params,started_at,finished_at")
        .eq("id", producer_job)
        .limit(1)
        .execute()
        .data
    )
    if not rows:
        raise ValueError("Producer queue job unavailable")
    job = rows[0]
    params = job.get("params") or {}
    if (
        job["id"] != producer_job
        or job["job_type"] != "FETCH_VREG_LOCAL"
        or job["status"] != "done"
        or params.get("company") != company
        or params.get("vreg_date") != reporting_date
        or params.get("force_refetch") is not True
    ):
        raise ValueError("Producer queue job does not match the required refresh")
    start = datetime.fromisoformat(job["started_at"])
    end = datetime.fromisoformat(job["finished_at"])
    minimum = datetime.fromisoformat(reusable_after)
    if any(t.utcoffset() is None for t in (start, end, minimum)) or end < start or end < minimum:
        raise ValueError("Producer queue job has no usable completion interval")
    legacy_path = Path(legacy_directory) / f"voucher_register_{identity.reporting_date.isoformat()}.xml"
    return read_verified_xml(root, identity, legacy_path, max(start, minimum), end)
