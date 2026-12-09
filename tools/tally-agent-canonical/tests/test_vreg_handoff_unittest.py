import datetime as dt
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import conftest  # Load agent dependency stubs.
from scripts import inv_movement_job as job
from scripts.inv_vreg_handoff import ExportIdentity, publish_validated_xml


COMPANY = "SASV 2026-2027"
DAY = "2026-12-06"
PRODUCER = "95fb617b-efda-4685-bf60-a782a8a72e6b"
START = dt.datetime(2026, 12, 7, 2, 30, tzinfo=dt.timezone.utc)
PAYLOAD = b"<ENVELOPE><BODY><DATA></DATA></BODY></ENVELOPE>"
TOKENS = {
    "company": COMPANY, "vreg_date": DAY, "run_key": "test",
    "vreg_producer_job_id": PRODUCER, "vreg_reusable_after": START.isoformat(),
}


class FixtureDb:
    def __init__(self):
        self.job = {
            "id": PRODUCER, "job_type": "FETCH_VREG_LOCAL", "status": "done",
            "params": {"company": COMPANY, "vreg_date": DAY, "force_refetch": True},
            "started_at": START.isoformat(),
            "finished_at": (START + dt.timedelta(seconds=30)).isoformat(),
        }
        self.calls = []

    def table(self, _): return self
    def select(self, _): return self
    def eq(self, *_): return self
    def limit(self, _): return self
    def execute(self): return SimpleNamespace(data=[self.job])

    def rpc(self, name, args):
        self.calls.append((name, args))
        data = {"lines_parsed": len(args["p_lines"])} if name == "ingest_inv_movement_day" else None
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=data))


class Handoff(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.path = self.root / f"voucher_register_{DAY}.xml"
        self.path.write_bytes(PAYLOAD)
        publish_validated_xml(self.root / "canonical-manifests",
                              ExportIdentity(COMPANY, dt.date.fromisoformat(DAY), PRODUCER),
                              PAYLOAD, START + dt.timedelta(seconds=10))
        self.db = FixtureDb()

    def run_upsert(self, tokens=TOKENS):
        with patch.object(job, "LOCAL_VREG_DIR", self.root), patch.object(
            job, "_fetch_or_raise", return_value=(PAYLOAD, job.require_valid_tally_source(PAYLOAD))
        ) as fetch:
            job.run_action("upsert", tokens, self.db)
        receipt = self.db.calls[-1][1]["p_receipt"]
        self.assertEqual(receipt["outcome"], "SUCCESS")
        self.assertIn("structure", receipt["details"])
        return fetch.call_count, {k: v for k, v in receipt["details"].items() if k != "structure"}

    def test_reuses_completed_producer_and_receipts_source(self):
        self.assertEqual(self.run_upsert(), (
            0, {"source_mode": "verified_legacy_handoff", "producer_job_id": PRODUCER}
        ))

    def test_wrong_company_falls_back(self):
        self.db.job["params"]["company"] = "another company"
        self.assertEqual(self.run_upsert()[0], 1)

    def test_corruption_falls_back(self):
        self.path.write_bytes(PAYLOAD.replace(b"DATA", b"XXXX"))
        self.assertEqual(self.run_upsert()[0], 1)

    def test_stale_producer_falls_back(self):
        stale = {**TOKENS, "vreg_reusable_after": (START + dt.timedelta(hours=1)).isoformat()}
        self.assertEqual(self.run_upsert(stale)[0], 1)

    def test_pending_producer_falls_back(self):
        self.db.job["status"] = "in_progress"
        self.assertEqual(self.run_upsert()[0], 1)

    def test_legacy_token_contract_does_not_lookup_producer(self):
        original = {k: TOKENS[k] for k in ("company", "vreg_date", "run_key")}
        self.assertEqual(self.run_upsert(original), (1, {"source_mode": "direct"}))


if __name__ == "__main__":
    unittest.main()
