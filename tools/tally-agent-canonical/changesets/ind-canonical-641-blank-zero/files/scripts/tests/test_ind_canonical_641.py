# scripts/tests/test_ind_canonical_641.py
"""Regression suite for the canonical IND acquisition / parse / publish contract (#641).

Runs offline: Tally is a fake `requests.post`, Supabase storage and RPC are in-memory fakes, and any attempt to touch a
table directly from a parser fails the test (publication must go through the governed RPC only).
"""
from __future__ import annotations

import gzip
import json
import os
import re
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest

os.environ.setdefault("AGENT_LOG_PATH", str(Path(tempfile.gettempdir()) / "ind641_test_agent.log"))

from scripts import ind_acquisition as ia                      # noqa: E402
from scripts import tally_fetch_generic as gen                 # noqa: E402
from scripts import parse_ind_stock_snapshot as pst            # noqa: E402
from scripts import parse_ind_monthly_consumption as pmo       # noqa: E402
from scripts.tally_source_validate import (                    # noqa: E402
    validate_tally_source, resolve_report_profile, PROFILE_STOCK_DSP, PROFILE_IND_STOCK_DSP, PROFILE_IND_MONTHLY_DSP,
)

REQ = Path(gen.TEMPLATE_DIR)
NOW = datetime(2026, 12, 23, 6, 0, tzinfo=timezone.utc)   # 23 Dec 2026 11:30 IST
CO_2627 = "SASV 2026-2027"
CO_2526 = "SASV 2025-2026"


# ----------------------------------------------------------------------------------------------------------- builders
def stock_xml(*items: tuple[str, list[tuple[str, str]]]) -> bytes:
    """items: (name, [(qty_text, rate_text), ...]) -> a Stock Summary style body."""
    out = ["<ENVELOPE>"]
    for name, blocks in items:
        out.append(f"<DSPACCNAME><DSPDISPNAME>{name}</DSPDISPNAME></DSPACCNAME>")
        for q, r in blocks:
            out.append(f"<DSPSTKINFO><DSPSTKCL><DSPCLQTY>{q}</DSPCLQTY><DSPCLRATE>{r}</DSPCLRATE>"
                       f"<DSPCLAMT>0</DSPCLAMT></DSPSTKCL></DSPSTKINFO>")
    out.append("</ENVELOPE>")
    return "".join(out).encode()


def monthly_xml(months: list[tuple[str, str | None, str | None]]) -> bytes:
    out = ["<ENVELOPE>"]
    for label, i, o in months:
        out.append(f"<DSPPERIOD>{label}</DSPPERIOD>")
        if i is None and o is None:
            continue
        s = "<DSPSTKINFO>"
        if i is not None:
            s += f"<DSPSTKIN><DSPINQTY>{i}</DSPINQTY></DSPSTKIN>"
        if o is not None:
            s += f"<DSPSTKOUT><DSPOUTQTY>{o}</DSPOUTQTY></DSPSTKOUT>"
        out.append(s + "</DSPSTKINFO>")
    out.append("</ENVELOPE>")
    return "".join(out).encode()


# --------------------------------------------------------------------------------------------------------------- fakes
class FakeStorage:
    def __init__(self):
        self.objects: dict[str, bytes] = {}
        self.uploads: list[tuple[str, dict]] = []

    def from_(self, bucket):
        return self

    def upload(self, path, file, file_options=None):
        self.uploads.append((path, dict(file_options or {})))
        if (file_options or {}).get("upsert") == "false" and path in self.objects:
            raise Exception("409 Duplicate: The resource already exists")
        self.objects[path] = bytes(file)

    def download(self, path):
        if path not in self.objects:
            raise Exception("404 not found")
        return self.objects[path]


class FakeRpc:
    def __init__(self, parent, name, args):
        self.parent, self.name, self.args = parent, name, args

    def execute(self):
        self.parent.rpc_calls.append((self.name, self.args))
        if self.parent.rpc_error:
            raise RuntimeError(self.parent.rpc_error)
        class R: pass
        r = R()
        r.data = self.parent.rpc_result
        return r


class FakeSb:
    def __init__(self):
        self.storage = FakeStorage()
        self.rpc_calls: list = []
        self.rpc_error: str | None = None
        self.rpc_result = {"status": "PUBLISHED"}

    def rpc(self, name, args):
        return FakeRpc(self, name, args)

    def table(self, *_a, **_k):  # the parsers must never write tables directly
        raise AssertionError("direct table access from an IND parser (must use the governed RPC)")


@pytest.fixture()
def sb(monkeypatch):
    fake = FakeSb()
    monkeypatch.setattr(ia, "supa", lambda: fake)
    monkeypatch.setattr(pst, "supa", lambda: fake)
    monkeypatch.setattr(pmo, "supa", lambda: fake)
    return fake


@pytest.fixture()
def tally(monkeypatch):
    """Fake Tally: records every POSTed body, answers with `state['body']`."""
    state = {"body": b"", "posts": []}

    class Resp:
        def __init__(self, content):
            self.content = content
            self.text = content.decode("utf-8", "replace")
        def raise_for_status(self):
            pass

    def post(url, data=None, headers=None, timeout=None):
        state["posts"].append(data.decode("utf-8"))
        return Resp(state["body"])

    monkeypatch.setattr(gen.requests, "post", post)
    monkeypatch.setattr(gen.time, "sleep", lambda *_: None)
    return state


def stock_key(group="IND", date="2026-12-23", run=None):
    run = run or str(uuid.uuid4())
    return f"raw/{date}/ind-stock/{group}/{run}.xml.gz", run


def monthly_key(frm="20261101", to="20261130", run=None):
    run = run or str(uuid.uuid4())
    return f"raw/ind-monthly/{frm}_{to}/{run}.xml.gz", run


IND_TPL = str(REQ / "ind_stock_and_rate_request.xml")
FUEL_TPL = str(REQ / "fuel_items_stock_and_rate_request.xml")
MON_TPL = str(REQ / "item_monthly_summary_request.xml")


# ============================================================================================ 1. token substitution
class TestTokens:
    def test_to_and_today_render_the_same_end(self):
        for tok in ({"FROM": "20261101", "TO": "20261130"}, {"FROM": "20261101", "TODAY": "20261130"},
                    {"FROM": "20261101", "TO": "20261130", "TODAY": "20261130"}):
            t = gen._normalize_tokens({**tok, "COMPANY": CO_2627, "ITEM": "x"})
            assert t["TO"] == t["TODAY"] == "20261130"
            for tpl in ("ind_stock_and_rate_request.xml", "item_monthly_summary_request.xml",
                        "rm_stock_and_rate_request.xml"):
                xml = gen.inject_tokens((REQ / tpl).read_text(encoding="utf-8"), t)
                assert "{{" not in xml and "20261130" in xml

    def test_historical_to_is_never_replaced_by_today(self):
        t = gen._normalize_tokens({"FROM": "20261101", "TO": "20261130", "COMPANY": "c"})
        xml = gen.inject_tokens((REQ / "ind_stock_and_rate_request.xml").read_text(encoding="utf-8"), t)
        assert "<SVTODATE>20261130</SVTODATE>" in xml
        assert xml.count("20261130") == 1 and "<SVFROMDATE>20261101</SVFROMDATE>" in xml

    def test_conflicting_end_dates_fail(self):
        with pytest.raises(gen.TokenResolutionError, match="TOKEN_CONFLICT"):
            gen._normalize_tokens({"FROM": "20261101", "TO": "20261130", "TODAY": "20261129"})

    def test_unresolved_placeholder_fails_before_post(self, tally):
        tpl = (REQ / "item_monthly_summary_request.xml").read_text(encoding="utf-8")
        with pytest.raises(gen.TokenResolutionError, match=r"TOKEN_UNRESOLVED.*ITEM"):
            gen.inject_tokens(tpl, gen._normalize_tokens({"FROM": "20261101", "TO": "20261130", "COMPANY": "c"}))
        with pytest.raises(gen.TokenResolutionError):
            gen._fetch_one_payload(tpl, gen._normalize_tokens({"FROM": "20261101", "TO": "20261130", "COMPANY": "c"}))
        assert tally["posts"] == []          # nothing was posted

    def test_historical_request_without_end_is_refused(self):
        with pytest.raises(gen.TokenResolutionError, match="TOKEN_MISSING_END"):
            gen._normalize_tokens({"FROM": "20250401", "COMPANY": "c"})
        # a "today" request with no tokens at all keeps its old behaviour
        t = gen._normalize_tokens({"COMPANY": "c"})
        assert t["FROM"] == t["TO"] == t["TODAY"] == datetime.now().strftime("%Y%m%d")

    def test_malformed_and_reversed_dates(self):
        for bad in ({"FROM": "2026-11-01", "TO": "20261130"}, {"FROM": "20261131", "TO": "20261201"},
                    {"FROM": "20261201", "TO": "20261101"}):
            with pytest.raises(gen.TokenResolutionError):
                gen._normalize_tokens(bad)

    def test_company_and_item_are_xml_escaped(self):
        t = gen._normalize_tokens({"FROM": "20261101", "TO": "20261130", "COMPANY": "A & B <Ltd>", "ITEM": 'Tea "5" & <co>'})
        xml = gen.inject_tokens((REQ / "item_monthly_summary_request.xml").read_text(encoding="utf-8"), t)
        assert "A &amp; B &lt;Ltd&gt;" in xml and "Tea &quot;5&quot; &amp; &lt;co&gt;" in xml

    def test_every_chunk_renders_its_own_end(self, monkeypatch):
        seen = []
        monkeypatch.setattr(gen, "_fetch_one_payload", lambda tpl, tok, report_profile=None: seen.append(dict(tok)) or "<x/>")
        monkeypatch.setattr(gen, "upload_raw", lambda *a, **k: a[0])
        gen._chunked_fetch_and_upload("rm_stock_and_rate_request.xml", "raw/2026-12-01/k",
                                      {"FROM": "20261101", "TO": "20261210", "COMPANY": "c"})
        assert [(t["FROM"], t["TODAY"], t["TO"]) for t in seen] == [
            ("20261101", "20261201", "20261201"), ("20261202", "20261210", "20261210")]


# ================================================================================================== 2. source validation
class TestValidator:
    def test_empty_envelopes_are_rejected_for_ind_but_not_elsewhere(self):
        for body in (b"<ENVELOPE></ENVELOPE>", b"<ENVELOPE/>", b"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY/></ENVELOPE>"):
            r = validate_tally_source(body, report_profile=PROFILE_IND_STOCK_DSP)
            assert not r.ok and r.code == "EMPTY_IND_STOCK_REPORT" and not r.parsing_allowed
            r2 = validate_tally_source(body, report_profile=PROFILE_STOCK_DSP)   # RM/PLM/godown semantics unchanged
            assert r2.ok and r2.code == "VALID_EMPTY_STOCK_DSP"

    def test_explicit_zero_quantity_item_is_valid(self):
        r = validate_tally_source(stock_xml(("Zero item", [("0", "0")])), report_profile=PROFILE_IND_STOCK_DSP)
        assert r.ok and r.code == "VALID_IND_STOCK_DSP"

    def test_wrong_report_is_rejected(self):
        wrong = b"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><TALLYMESSAGE><VOUCHER/></TALLYMESSAGE></DATA></BODY></ENVELOPE>"
        assert not validate_tally_source(wrong, report_profile=PROFILE_IND_STOCK_DSP).ok
        assert not validate_tally_source(wrong, report_profile=PROFILE_IND_MONTHLY_DSP).ok

    def test_monthly_needs_periods(self):
        assert not validate_tally_source(b"<ENVELOPE/>", report_profile=PROFILE_IND_MONTHLY_DSP).ok
        assert validate_tally_source(monthly_xml([("November", None, None)]), report_profile=PROFILE_IND_MONTHLY_DSP).ok

    def test_template_profiles(self):
        assert resolve_report_profile(IND_TPL, "ind_stock_and_rate_request.xml") == PROFILE_IND_STOCK_DSP
        assert resolve_report_profile(FUEL_TPL, None) == PROFILE_IND_STOCK_DSP
        assert resolve_report_profile(MON_TPL, None) == PROFILE_IND_MONTHLY_DSP
        assert resolve_report_profile(str(REQ / "rm_stock_and_rate_request.xml"), None) == PROFILE_STOCK_DSP
        assert resolve_report_profile(str(REQ / "plm_stock_and_rate_request.xml"), None) == PROFILE_STOCK_DSP

    def test_tally_error_payloads_still_rejected(self):
        bad = b"<ENVELOPE><LINEERROR>Company not loaded</LINEERROR></ENVELOPE>"
        assert not validate_tally_source(bad, report_profile=PROFILE_IND_STOCK_DSP).ok


# ====================================================================================================== 3. stock parser
class TestStockParser:
    def test_zero_negative_positive_and_units(self):
        rows, s = pst.parse_stock_report(stock_xml(
            ("Zero", [("0", "10.00/Kg.")]), ("Neg", [("-3.5 Kg.", "")]), ("Pos", [("1,236.250 Kg.", "52.00/Kg.")])))
        by = {r["tally_item_name"]: r for r in rows}
        assert by["Zero"]["qty_value"] == "0" and by["Zero"]["qty_state"] == "REPORTED"
        assert by["Neg"]["qty_value"] == "-3.5" and by["Neg"]["rate_value"] is None
        assert by["Pos"]["qty_value"] == "1236.250" and by["Pos"]["rate_value"] == "52.00" and by["Pos"]["uom_text"] == "Kg."
        assert (s["zero_qty_items"], s["negative_qty_items"], s["positive_qty_items"]) == (1, 1, 1)

    def test_listed_blank_quantity_is_zero_stock_and_missing_rate_stays_unknown(self):
        rows, s = pst.parse_stock_report(stock_xml(("Blank", [("", "")]), ("Real", [("4 Nos", "")])))
        blank = next(r for r in rows if r["tally_item_name"] == "Blank")
        assert blank["qty_value"] == "0" and blank["qty_state"] == "REPORTED" and blank["rate_value"] is None
        assert s["blank_zero_items"] == 1 and s["zero_qty_items"] == 1 and s["unknown_qty_items"] == 0 and s["unknown_rate_items"] == 2

    def test_item_without_closing_block_is_unknown(self):
        body = b"<ENVELOPE><DSPACCNAME><DSPDISPNAME>Lonely</DSPDISPNAME></DSPACCNAME>" + stock_xml(("Real", [("2 Nos", "")]))[len(b"<ENVELOPE>"):]
        rows, s = pst.parse_stock_report(body)
        lonely = next(r for r in rows if r["tally_item_name"] == "Lonely")
        assert lonely["qty_state"] == "NOT_REPORTED" and lonely["qty_value"] is None      # absent item structure stays unknown, never zero
        assert s["no_block_items"] == 1 and s["unknown_qty_items"] == 1

    @pytest.mark.parametrize("body,code", [
        (b"<ENVELOPE></ENVELOPE>", "NO_ITEMS"),
        (b"<ENVELOPE><DSPACCNAME><DSPDISPNAME>A</DSPDISPNAME></DSPACCNAME></ENVELOPE>", "NO_CLOSING_STRUCTURE"),
        (stock_xml(("A", [("", "")]), ("B", [("", "")])), "NO_QUANTITIES"),
        (stock_xml(("A", [("1 Kg", "")]), ("A", [("2 Kg", "")])), "DUPLICATE_ITEM"),
        (stock_xml(("A", [("1 Kg", ""), ("2 Nos", "")])), "UOM_MISMATCH"),
        (stock_xml(("A", [("abc", "")])), "UNPARSEABLE_NUMBER"),
        (b"<ENVELOPE><DSPACCNAME>", "MALFORMED_XML"),
    ])
    def test_unusable_reports_are_rejected(self, body, code):
        with pytest.raises(ia.IndSourceError) as e:
            pst.parse_stock_report(body)
        assert e.value.code == code and isinstance(e.value, ValueError)

    def test_multiple_godown_blocks_are_summed_not_double_counted(self):
        rows, s = pst.parse_stock_report(stock_xml(("A", [("10 Kg", "5"), ("30 Kg", "9")])))
        assert rows[0]["qty_value"] == "40" and rows[0]["rate_value"] == "8.00" and s["multi_block_items"] == 1

    def test_blank_block_among_printed_blocks_adds_zero(self):
        rows, _ = pst.parse_stock_report(stock_xml(("A", [("10 Kg", ""), ("", "")]), ("B", [("1", "")])))
        a = next(r for r in rows if r["tally_item_name"] == "A")
        assert a["qty_state"] == "REPORTED" and a["qty_value"] == "10"


# ==================================================================================================== 4. monthly parser
class TestMonthlyParser:
    D = staticmethod(lambda y, m, d: __import__("datetime").date(y, m, d))

    def test_exact_months_and_explicit_zero_vs_unreported(self):
        rows, s = pmo.parse_monthly_report(monthly_xml([
            ("October", "10 Kg.", "0 Kg."), ("November", None, None), ("December", "5 Kg.", "7.5 Kg.")]),
            self.D(2026, 10, 1), self.D(2026, 12, 31))
        assert [r["month_start_date"] for r in rows] == ["2026-10-01", "2026-11-01", "2026-12-01"]
        assert rows[0]["out_qty_value"] == "0" and rows[0]["qty_state"] == "REPORTED"          # printed zero is real zero
        assert rows[1]["qty_state"] == "NO_MOVEMENT_LISTED" and rows[1]["out_qty_value"] == "0"  # listed, blank outward = zero consumption
        assert rows[1]["in_qty_value"] is None
        assert rows[2]["out_qty_value"] == "7.5" and rows[2]["uom_text"] == "Kg."
        assert s["months"] == 3 and s["not_reported_months"] == 0 and s["no_movement_months"] == 1 and s["zero_out_months"] == 2

    def test_inward_only_month_has_zero_outward(self):
        rows, _s = pmo.parse_monthly_report(monthly_xml([("November", "4 Kg.", None)]), self.D(2026, 11, 1), self.D(2026, 11, 30))
        assert rows[0]["qty_state"] == "NO_MOVEMENT_LISTED" and rows[0]["out_qty_value"] == "0" and rows[0]["in_qty_value"] == "4"

    def test_policy_is_zero_listed_and_can_be_reverted_by_a_reviewed_switch(self, monkeypatch):
        assert pmo.BLANK_MONTH_POLICY == "ZERO_LISTED"
        monkeypatch.setattr(pmo, "BLANK_MONTH_POLICY", "NOT_REPORTED")
        rows, s = pmo.parse_monthly_report(monthly_xml([("November", None, None)]), self.D(2026, 11, 1), self.D(2026, 11, 30))
        assert rows[0]["qty_state"] == "NOT_REPORTED" and rows[0]["out_qty_value"] is None and s["not_reported_months"] == 1

    @pytest.mark.parametrize("months", [
        [("October", "1", "1")],                                              # December missing / November missing
        [("October", "1", "1"), ("December", "1", "1")],                      # gap
        [("October", "1", "1"), ("November", "1", "1"), ("December", "1", "1"), ("January", "1", "1")],  # extra
        [("October", "1", "1"), ("October", "1", "1"), ("November", "1", "1")],                          # repeated
    ])
    def test_month_coverage_must_match_exactly(self, months):
        with pytest.raises(ia.IndSourceError) as e:
            pmo.parse_monthly_report(monthly_xml(months), self.D(2026, 10, 1), self.D(2026, 11, 30) if len(months) < 3 else self.D(2026, 12, 31))
        assert e.value.code in ("MONTH_COVERAGE_MISMATCH",)

    def test_no_periods_and_mixed_units_rejected(self):
        with pytest.raises(ia.IndSourceError, match="NO_PERIODS"):
            pmo.parse_monthly_report(b"<ENVELOPE/>", self.D(2026, 11, 1), self.D(2026, 11, 30))
        with pytest.raises(ia.IndSourceError, match="UOM_MISMATCH"):
            pmo.parse_monthly_report(monthly_xml([("November", "1 Kg", "2 Nos")]), self.D(2026, 11, 1), self.D(2026, 11, 30))

    def test_period_rules(self):
        D = self.D
        today = D(2026, 12, 23)
        assert len(ia.validate_monthly_period(D(2025, 12, 1), D(2026, 3, 31), today=today)) == 4
        for frm, to, code in [(D(2026, 11, 2), D(2026, 11, 30), "PERIOD_NOT_MONTH_START"),
                              (D(2026, 11, 1), D(2026, 11, 29), "PERIOD_NOT_MONTH_END"),
                              (D(2026, 12, 1), D(2026, 12, 31), "PERIOD_NOT_CLOSED"),        # current month
                              (D(2027, 1, 1), D(2027, 1, 31), "PERIOD_NOT_CLOSED"),          # future
                              (D(2026, 2, 1), D(2026, 5, 31), "PERIOD_CROSSES_FY"),
                              (D(2026, 4, 1), D(2026, 3, 31), "PERIOD_REVERSED")]:
            with pytest.raises(ia.IndSourceError) as e:
                ia.validate_monthly_period(frm, to, today=today)
            assert e.value.code == code, (frm, to)
        assert len(ia.validate_monthly_period(D(2026, 4, 1), D(2026, 11, 30), today=today)) == 8
        # a month is closed from the day after it ends (IST)
        assert ia.validate_monthly_period(D(2026, 11, 1), D(2026, 11, 30), today=D(2026, 12, 1))

    def test_company_must_match_financial_year(self):
        D = self.D
        ia._check_company_fy(CO_2627, D(2026, 11, 1))
        ia._check_company_fy(CO_2526, D(2026, 3, 1))
        ia._check_company_fy("Some Company", D(2026, 3, 1))          # no FY in the name: nothing to check
        with pytest.raises(ia.IndSourceError, match="COMPANY_FY_MISMATCH"):
            ia._check_company_fy(CO_2627, D(2026, 3, 1))             # Dec-Mar belong to the previous FY company
        with pytest.raises(ia.IndSourceError, match="COMPANY_FY_MISMATCH"):
            ia._check_company_fy(CO_2526, D(2026, 4, 1))


# ============================================================================================= 5. acquisition (fetch)
class TestAcquisition:
    BODY = stock_xml(("Item A", [("0", "")]), ("Item B", [("12.5 Kg.", "40.00/Kg.")]))

    def toks(self, **kw):
        t = {"COMPANY": CO_2627, "FROM": "20260401", "TO": "20261223"}
        t.update(kw)
        return t

    def test_stock_fetch_is_one_unchunked_post_with_run_scoped_objects(self, sb, tally):
        tally["body"] = self.BODY
        key, run = stock_key()
        m = ia.fetch_ind_report(IND_TPL, key, self.toks(), now=NOW)
        assert len(tally["posts"]) == 1                                    # FY-to-date is NOT sliced into 31-day windows
        assert "<SVFROMDATE>20260401</SVFROMDATE>" in tally["posts"][0] and "<SVTODATE>20261223</SVTODATE>" in tally["posts"][0]
        assert "INDIRECT MATERIALS AND UTILITIES" in tally["posts"][0]
        assert set(sb.storage.objects) == {key, key + ".manifest.json"}
        assert all(o.get("upsert") == "false" for _p, o in sb.storage.uploads)   # create-only
        assert m["run_id"] == run and m["summary"]["items"] == 2 and m["summary"]["zero_qty_items"] == 1
        assert gzip.decompress(sb.storage.objects[key]) == self.BODY

    def test_fuel_is_a_separate_source_with_its_own_key(self, sb, tally):
        tally["body"] = stock_xml(("Diesel", [("100 Ltr.", "90")]))
        key, _ = stock_key("FUEL")
        m = ia.fetch_ind_report(FUEL_TPL, key, self.toks(), now=NOW)
        assert m["source_group"] == "FUEL" and "<STOCKGROUPNAME>FUEL</STOCKGROUPNAME>" in tally["posts"][0]
        with pytest.raises(ia.IndSourceError, match="SAVE_KEY_GROUP"):
            ia.fetch_ind_report(FUEL_TPL, stock_key("IND")[0], self.toks(), now=NOW)

    def test_empty_report_stores_nothing(self, sb, tally):
        tally["body"] = b"<ENVELOPE></ENVELOPE>"
        key, _ = stock_key()
        with pytest.raises(Exception):
            ia.fetch_ind_report(IND_TPL, key, self.toks(), now=NOW)
        assert sb.storage.objects == {}

    def test_invalid_rows_store_nothing(self, sb, tally):
        tally["body"] = stock_xml(("A", [("1 Kg", "")]), ("A", [("2 Kg", "")]))
        key, _ = stock_key()
        with pytest.raises(ia.IndSourceError, match="DUPLICATE_ITEM"):
            ia.fetch_ind_report(IND_TPL, key, self.toks(), now=NOW)
        assert sb.storage.objects == {}

    @pytest.mark.parametrize("kw,code", [
        ({"TO": "20261222"}, "DATE_MISMATCH"),                  # key says 23 Dec
        ({"FROM": "20260501"}, "STOCK_FROM_NOT_FY_START"),
        ({"COMPANY": "SASV 2025-2026"}, "COMPANY_FY_MISMATCH"),
        ({"COMPANY": " "}, "COMPANY_REQUIRED"),
    ])
    def test_stock_request_contract(self, sb, tally, kw, code):
        tally["body"] = self.BODY
        with pytest.raises(ia.IndSourceError) as e:
            ia.fetch_ind_report(IND_TPL, stock_key()[0], self.toks(**kw), now=NOW)
        assert e.value.code == code and tally["posts"] == []

    def test_future_date_and_bad_key_shape(self, sb, tally):
        with pytest.raises(ia.IndSourceError, match="FUTURE_DATE"):
            ia.fetch_ind_report(IND_TPL, stock_key(date="2026-12-24")[0], self.toks(TO="20261224"), now=NOW)
        for bad in ("raw/2026-12-23/ind_stock_and_rate.xml", "raw/2026-12-23/consumables_stock_and_rate.xml",
                    "raw/2026-12-23/ind-stock/IND/not-a-uuid.xml.gz"):
            with pytest.raises(ia.IndSourceError, match="SAVE_KEY_SHAPE"):
                ia.fetch_ind_report(IND_TPL, bad, self.toks(), now=NOW)

    def test_template_group_is_verified_against_the_file_name(self, sb, tally, monkeypatch, tmp_path):
        (tmp_path / "ind_stock_and_rate_request.xml").write_text(
            (REQ / "ind_stock_and_rate_request.xml").read_text(encoding="utf-8").replace("INDIRECT MATERIALS AND UTILITIES", "CONSUMABLES"),
            encoding="utf-8")
        monkeypatch.setattr(gen, "TEMPLATE_DIR", tmp_path)
        tally["body"] = self.BODY
        with pytest.raises(ia.IndSourceError, match="TEMPLATE_GROUP_MISMATCH"):
            ia.fetch_ind_report("ind_stock_and_rate_request.xml", stock_key()[0], self.toks(), now=NOW)
        assert tally["posts"] == []

    def test_monthly_fetch_uses_one_bounded_request(self, sb, tally):
        tally["body"] = monthly_xml([("November", "10 Kg.", "4 Kg.")])
        key, run = monthly_key()
        m = ia.fetch_ind_report(MON_TPL, key, {"COMPANY": CO_2627, "FROM": "20261101", "TO": "20261130",
                                               "ITEM": "Tea & Co <5>", "SOURCE_GROUP": "FUEL"}, now=NOW)
        assert len(tally["posts"]) == 1 and "Tea &amp; Co &lt;5&gt;" in tally["posts"][0]
        assert "<SVTODATE>20261130</SVTODATE>" in tally["posts"][0]
        assert m["kind"] == "MONTHLY" and m["item_name"] == "Tea & Co <5>" and m["source_group"] == "FUEL"

    @pytest.mark.parametrize("kw,code", [
        ({"FROM": "20261201", "TO": "20261231"}, "PERIOD_NOT_CLOSED"),
        ({"SOURCE_GROUP": "RM Consumable"}, "SOURCE_GROUP_REQUIRED"),
        ({"ITEM": ""}, "ITEM_REQUIRED"),
        ({"COMPANY": CO_2526}, "COMPANY_FY_MISMATCH"),
    ])
    def test_monthly_request_contract(self, sb, tally, kw, code):
        tally["body"] = monthly_xml([("November", "1", "1")])
        t = {"COMPANY": CO_2627, "FROM": "20261101", "TO": "20261130", "ITEM": "x", "SOURCE_GROUP": "FUEL"}
        t.update(kw)
        key, _ = monthly_key(t["FROM"], t["TO"])
        with pytest.raises(ia.IndSourceError) as e:
            ia.fetch_ind_report(MON_TPL, key, t, now=NOW)
        assert e.value.code == code and tally["posts"] == []

    def test_retry_after_partial_success_is_idempotent_but_conflicts_are_refused(self, sb, tally):
        tally["body"] = self.BODY
        key, _ = stock_key()
        ia.fetch_ind_report(IND_TPL, key, self.toks(), now=NOW)
        del sb.storage.objects[key + ".manifest.json"]                       # crash between body and manifest
        ia.fetch_ind_report(IND_TPL, key, self.toks(), now=NOW)              # same bytes: accepted
        assert key + ".manifest.json" in sb.storage.objects
        tally["body"] = stock_xml(("Other", [("9 Kg", "")]))
        del sb.storage.objects[key + ".manifest.json"]
        with pytest.raises(ia.IndSourceError, match="RUN_OBJECT_CONFLICT"):
            ia.fetch_ind_report(IND_TPL, key, self.toks(), now=NOW)

    # ---- immutable retry (same run identity) ----------------------------------------------------------------------------
    LATER = NOW + __import__("datetime").timedelta(hours=7)

    def _stored(self, sb, tally):
        tally["body"] = self.BODY
        key, run = stock_key()
        m1 = ia.fetch_ind_report(IND_TPL, key, self.toks(), now=NOW)
        return key, run, m1

    def test_same_run_retry_with_a_different_clock_reuses_the_complete_pair(self, sb, tally):
        key, _run, m1 = self._stored(sb, tally)
        posts, uploads, before = len(tally["posts"]), len(sb.storage.uploads), dict(sb.storage.objects)
        tally["body"] = stock_xml(("Other", [("9 Kg", "")]))                    # Tally would answer differently now
        m2 = ia.fetch_ind_report(IND_TPL, key, self.toks(), now=self.LATER)
        assert m2 == m1 and m2["fetched_at"] == m1["fetched_at"]                 # original evidence, original clock
        assert len(tally["posts"]) == posts and len(sb.storage.uploads) == uploads and sb.storage.objects == before

    def test_partial_upload_is_completed_without_replacing_the_body(self, sb, tally):
        key, _run, m1 = self._stored(sb, tally)
        body_obj = sb.storage.objects[key]
        del sb.storage.objects[key + ".manifest.json"]                           # crash between body and manifest
        posts = len(tally["posts"])
        m2 = ia.fetch_ind_report(IND_TPL, key, self.toks(), now=self.LATER)      # identical bytes, later clock
        assert len(tally["posts"]) == posts + 1                                  # a partial pair needs the source again to prove the body
        assert sb.storage.objects[key] is body_obj                               # the stored body object was never rewritten
        assert m2["sha256"] == m1["sha256"] and m2["fetched_at"] != m1["fetched_at"]
        assert [p for p, _o in sb.storage.uploads].count(key) == 1               # body uploaded exactly once overall
        m3 = ia.fetch_ind_report(IND_TPL, key, self.toks(), now=NOW)             # and now it is a complete pair again: reused
        assert m3 == m2

    def test_manifest_without_body_is_never_repaired_by_overwriting(self, sb, tally):
        key, _run, _m = self._stored(sb, tally)
        del sb.storage.objects[key]
        with pytest.raises(ia.IndSourceError, match="RUN_OBJECT_PARTIAL"):
            ia.fetch_ind_report(IND_TPL, key, self.toks(), now=self.LATER)
        assert key not in sb.storage.objects

    def test_stored_pair_for_another_identity_or_with_a_damaged_body_is_rejected(self, sb, tally):
        key, _run, _m = self._stored(sb, tally)
        other = dict(self.toks(), COMPANY=CO_2526)
        with pytest.raises(ia.IndSourceError):                                   # FY/company contract fails before storage is consulted
            ia.fetch_ind_report(IND_TPL, key, other, now=self.LATER)
        sb.storage.objects[key] = gzip.compress(stock_xml(("Tampered", [("1 Kg", "")])))
        with pytest.raises(ia.IndSourceError, match="OBJECT_HASH_MISMATCH"):
            ia.fetch_ind_report(IND_TPL, key, self.toks(), now=self.LATER)


# ===================================================================================== 6. parse + governed publication
class TestPublication:
    def publish_stock(self, sb, tally, body, group="IND", tpl=IND_TPL, date="2026-12-23", **kw):
        tally["body"] = body
        key, run = stock_key(group, date)
        ia.fetch_ind_report(tpl, key, {"COMPANY": CO_2627, "FROM": "20260401", "TO": date.replace("-", "")}, now=NOW)
        grp = {"IND": ia.GROUP_IND, "FUEL": ia.GROUP_FUEL}[group]
        return key, run, grp

    def test_publish_goes_through_one_rpc_with_provenance(self, sb, tally):
        key, run, grp = self.publish_stock(sb, tally, stock_xml(("A", [("0", "")]), ("B", [("5 Kg", "10")])))
        ev = pst.parse_and_load_ind_snapshot(key, "2026-12-23", run, grp, CO_2627, sb=sb)
        (name, args), = sb.rpc_calls
        assert name == "ind_publish_stock_snapshot_v1"
        assert args["p_run"]["source_group"] == grp and args["p_run"]["run_id"] == run
        assert args["p_run"]["source_hash"] == json.loads(sb.storage.objects[key + ".manifest.json"])["sha256"]
        assert len(args["p_rows"]) == 2 and args["p_run"]["summary"]["zero_qty_items"] == 1
        assert ev["ind_publication"]["status"] == "PUBLISHED" and ev["ind_publication"]["rows"] == 2

    def test_failed_publication_raises_and_touches_no_table(self, sb, tally):
        key, run, grp = self.publish_stock(sb, tally, stock_xml(("A", [("3 Kg", "")])))
        sb.rpc_error = "simulated database failure"
        with pytest.raises(RuntimeError):
            pst.parse_and_load_ind_snapshot(key, "2026-12-23", run, grp, sb=sb)   # FakeSb.table() would assert

    def test_unconfirmed_publication_is_a_failure(self, sb, tally):
        key, run, grp = self.publish_stock(sb, tally, stock_xml(("A", [("3 Kg", "")])))
        sb.rpc_result = {"status": "REJECTED"}
        with pytest.raises(ia.IndSourceError, match="PUBLISH_NOT_CONFIRMED"):
            pst.parse_and_load_ind_snapshot(key, "2026-12-23", run, grp, sb=sb)

    def test_retry_is_idempotent(self, sb, tally):
        key, run, grp = self.publish_stock(sb, tally, stock_xml(("A", [("3 Kg", "")])))
        pst.parse_and_load_ind_snapshot(key, "2026-12-23", run, grp, sb=sb)
        sb.rpc_result = {"status": "ALREADY_PUBLISHED"}
        ev = pst.parse_and_load_ind_snapshot(key, "2026-12-23", run, grp, sb=sb)
        assert ev["ind_publication"]["status"] == "ALREADY_PUBLISHED"
        assert sb.rpc_calls[0][1]["p_run"]["source_hash"] == sb.rpc_calls[1][1]["p_run"]["source_hash"]

    def test_stale_or_other_run_objects_are_never_selected(self, sb, tally):
        # a previous successful run sits in storage; the new job names ITS OWN run id and gets only its own object
        old_key, old_run, grp = self.publish_stock(sb, tally, stock_xml(("Old", [("999 Kg", "")])))
        new_key, new_run, _ = self.publish_stock(sb, tally, stock_xml(("New", [("1 Kg", "")])))
        pst.parse_and_load_ind_snapshot(new_key, "2026-12-23", new_run, grp, sb=sb)
        assert [r["tally_item_name"] for r in sb.rpc_calls[-1][1]["p_rows"]] == ["New"]
        # job naming a run whose object is absent fails; no fallback to "the latest chunk"
        missing, mrun = stock_key()
        with pytest.raises(Exception):
            pst.parse_and_load_ind_snapshot(missing, "2026-12-23", mrun, grp, sb=sb)
        # job whose key and run id disagree
        with pytest.raises(ia.IndSourceError, match="JOB_KEY_MISMATCH"):
            pst.parse_and_load_ind_snapshot(new_key, "2026-12-23", old_run, grp, sb=sb)
        with pytest.raises(ia.IndSourceError, match="JOB_KEY_MISMATCH"):
            pst.parse_and_load_ind_snapshot(new_key, "2026-12-22", new_run, grp, sb=sb)

    def test_tampered_or_mismatched_object_is_refused(self, sb, tally):
        key, run, grp = self.publish_stock(sb, tally, stock_xml(("A", [("3 Kg", "")])))
        good = sb.storage.objects[key]
        sb.storage.objects[key] = gzip.compress(stock_xml(("A", [("4 Kg", "")])))
        with pytest.raises(ia.IndSourceError, match="OBJECT_HASH_MISMATCH"):
            pst.parse_and_load_ind_snapshot(key, "2026-12-23", run, grp, sb=sb)
        sb.storage.objects[key] = good
        with pytest.raises(ia.IndSourceError, match="MANIFEST_MISMATCH"):          # wrong company expectation
            pst.parse_and_load_ind_snapshot(key, "2026-12-23", run, grp, "SASV 2025-2026", sb=sb)
        with pytest.raises(ia.IndSourceError, match="JOB_KEY_MISMATCH"):           # group disagrees with the object key
            pst.parse_and_load_ind_snapshot(key, "2026-12-23", run, ia.GROUP_FUEL, sb=sb)

    def test_both_groups_publish_independently(self, sb, tally):
        k1, r1, g1 = self.publish_stock(sb, tally, stock_xml(("Glue", [("0", "")])), "IND", IND_TPL)
        k2, r2, g2 = self.publish_stock(sb, tally, stock_xml(("Diesel", [("50 Ltr.", "90")])), "FUEL", FUEL_TPL)
        pst.parse_and_load_ind_snapshot(k1, "2026-12-23", r1, g1, sb=sb)
        pst.parse_and_load_ind_snapshot(k2, "2026-12-23", r2, g2, sb=sb)
        groups = [c[1]["p_run"]["source_group"] for c in sb.rpc_calls]
        assert groups == [ia.GROUP_IND, ia.GROUP_FUEL]                      # each RPC is scoped to ONE group

    def test_monthly_publication(self, sb, tally):
        tally["body"] = monthly_xml([("October", "1 Kg", "0 Kg"), ("November", None, None)])
        key, run = monthly_key("20261001", "20261130")
        ia.fetch_ind_report(MON_TPL, key, {"COMPANY": CO_2627, "FROM": "20261001", "TO": "20261130",
                                           "ITEM": "Gum", "SOURCE_GROUP": ia.GROUP_IND}, now=NOW)
        ev = pmo.parse_and_load_ind_monthly(key, run, "Gum", "2026-10-01", "2026-11-30", ia.GROUP_IND, CO_2627, sb=sb, now=NOW)
        name, args = sb.rpc_calls[-1]
        assert name == "ind_publish_monthly_consumption_v1" and len(args["p_rows"]) == 2
        assert [r["qty_state"] for r in args["p_rows"]] == ["REPORTED", "NO_MOVEMENT_LISTED"]
        assert args["p_rows"][1]["out_qty_value"] == "0"
        assert ev["ind_publication"]["rows"] == 2
        with pytest.raises(ia.IndSourceError, match="PERIOD_NOT_CLOSED"):
            pmo.parse_and_load_ind_monthly(key, run, "Gum", "2026-10-01", "2026-11-30", ia.GROUP_IND, sb=sb,
                                           now=datetime(2026, 11, 15, tzinfo=timezone.utc))

    def test_monthly_report_missing_a_month_publishes_nothing(self, sb, tally):
        tally["body"] = monthly_xml([("October", "1 Kg", "0 Kg")])
        key, run = monthly_key("20261001", "20261130")
        with pytest.raises(ia.IndSourceError, match="MONTH_COVERAGE_MISMATCH"):
            ia.fetch_ind_report(MON_TPL, key, {"COMPANY": CO_2627, "FROM": "20261001", "TO": "20261130",
                                               "ITEM": "Gum", "SOURCE_GROUP": ia.GROUP_IND}, now=NOW)
        assert sb.storage.objects == {} and sb.rpc_calls == []


# ============================================================================== 7. agent wiring / preserved workflows
class TestAgentWiring:
    def test_version_and_job_types(self):
        from scripts import agent
        assert agent.AGENT_VER == ia.IND_AGENT_VERSION
        for jt in ("PARSE_IND_STOCK_SNAPSHOT", "PARSE_IND_MONTHLY"):
            assert jt in agent.SOURCE_KEY_PARSER_TYPES
        for jt in ia.RETIRED_JOB_TYPES:
            assert jt not in agent.SOURCE_KEY_PARSER_TYPES

    def test_retired_job_types_fail_closed(self):
        src = (Path(__file__).resolve().parents[1] / "agent.py").read_text(encoding="utf-8")
        assert "elif jt in RETIRED_JOB_TYPES:" in src and "raise NonRetryableJobError" in src
        assert "parse_consumables_stock_snapshot" not in src and "parse_fuel_stock_snapshot" not in src
        assert "parse_item_monthly_consumption" not in src

    def test_worker_routes_only_ind_templates(self, monkeypatch):
        from scripts import fetch_xml_worker as w
        calls = []
        monkeypatch.setattr(ia, "fetch_ind_report", lambda *a, **k: calls.append(("ind", a)))
        monkeypatch.setattr(gen, "fetch_and_upload", lambda *a, **k: calls.append(("gen", a)))
        for tpl, want in (("ind_stock_and_rate_request.xml", "ind"), ("D:\\tally-agent\\config\\requests\\fuel_items_stock_and_rate_request.xml", "ind"),
                          ("item_monthly_summary_request.xml", "ind"), ("rm_stock_and_rate_request.xml", "gen"),
                          ("plm_stock_and_rate_request.xml", "gen"), ("capital_accounts_request.xml", "gen"),
                          ("consumables_stock_and_rate_request.xml", "gen")):
            calls.clear()
            monkeypatch.setattr("sys.argv", ["w", json.dumps({"request_path": tpl, "save_key": "k", "tokens": {}})])
            assert w.main() == 0
            assert calls[0][0] == want, tpl

    def test_worker_exit_code_3_for_deterministic_errors_and_guard_does_not_retry(self, monkeypatch):
        from scripts import fetch_xml_worker as w, fetch_xml_guard as g
        monkeypatch.setattr(ia, "fetch_ind_report", lambda *a, **k: (_ for _ in ()).throw(ia.IndSourceError("X")))
        monkeypatch.setattr("sys.argv", ["w", json.dumps({"request_path": "ind_stock_and_rate_request.xml", "save_key": "k"})])
        assert w.main() == 3
        monkeypatch.setattr(gen, "fetch_and_upload", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("tally down")))
        monkeypatch.setattr("sys.argv", ["w", json.dumps({"request_path": "rm_stock_and_rate_request.xml", "save_key": "k"})])
        assert w.main() == 1                                                # transient errors stay retryable
        class R: returncode = 3
        monkeypatch.setattr(g.subprocess, "run", lambda *a, **k: R())
        with pytest.raises(ValueError):
            g.run_xml_fetch_guarded("ind_stock_and_rate_request.xml", "k", {})

    def test_inventory_dispatch_is_preserved(self, monkeypatch):
        from scripts import fetch_xml_worker as w
        import types, sys
        seen = []
        fake = types.ModuleType("scripts.inv_movement_job")
        fake.run_dispatch = lambda rp, tok: seen.append(rp) or 0
        monkeypatch.setitem(sys.modules, "scripts.inv_movement_job", fake)
        monkeypatch.setattr("sys.argv", ["w", json.dumps({"request_path": "inv_movement_upsert.xml", "save_key": "k"})])
        assert w.main() == 0 and seen == ["inv_movement_upsert.xml"]

    def test_retired_files_are_not_imported_anywhere(self):
        root = Path(__file__).resolve().parents[1]
        for p in root.glob("*.py"):
            imports = [ln for ln in p.read_text(encoding="utf-8").splitlines() if re.match(r"\s*(from|import)\s", ln)]
            for old in ("parse_consumables_stock_snapshot", "parse_fuel_stock_snapshot", "parse_item_monthly_consumption"):
                assert not any(old in ln for ln in imports), (p.name, old)
