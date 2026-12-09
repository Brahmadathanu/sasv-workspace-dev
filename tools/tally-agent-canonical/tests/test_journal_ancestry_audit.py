"""Sanitised synthetic fixtures for the Journal ancestry audit (no Tally data)."""
from datetime import date

from scripts.journal_ancestry_audit import audit

DAY = date(2026, 6, 8)


def voucher(guid, number, vtype, body):
    return (f'<VOUCHER VCHTYPE="{vtype}"><GUID>{guid}</GUID><DATE>20260608</DATE>'
            f'<VOUCHERTYPENAME>{vtype}</VOUCHERTYPENAME><VOUCHERNUMBER>{number}</VOUCHERNUMBER>'
            f'{body}</VOUCHER>')


def register(*vouchers):
    return ('<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><TALLYMESSAGE>'
            + "".join(vouchers) + '</TALLYMESSAGE></DATA></BODY></ENVELOPE>').encode()


NESTED = ('<ALLLEDGERENTRIES.LIST><LEDGERNAME>Supplier A</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>'
          '<AMOUNT>100</AMOUNT><INVENTORYALLOCATIONS.LIST><STOCKITEMNAME>Item X</STOCKITEMNAME>'
          '<ACTUALQTY>10 Kg</ACTUALQTY><GODOWNNAME>W2</GODOWNNAME></INVENTORYALLOCATIONS.LIST>'
          '</ALLLEDGERENTRIES.LIST>')
DIRECT = ('<INVENTORYENTRIESIN.LIST><STOCKITEMNAME>Item X</STOCKITEMNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>'
          '<ACTUALQTY>5 Kg</ACTUALQTY></INVENTORYENTRIESIN.LIST>')


def test_nested_stock_outside_journal_is_still_reported_as_unparsed():
    result = audit(register(voucher("g1", "001", "Credit Purchase", NESTED)), DAY, numbers={"001"})
    v = result["vouchers"][0]
    assert v["stock_item_count"] == 1 and v["parser_emitted"] == []
    assert not v["stock_elements"][0]["under_parser_container"]
    assert result["selected_with_stock_elements_but_no_parser_lines"] == 1
    assert result["stock_paths_by_voucher_type"]["Credit Purchase"] == {
        "ALLLEDGERENTRIES.LIST/INVENTORYALLOCATIONS.LIST": 1}


def test_supported_container_is_parsed_and_names_are_hashed():
    result = audit(register(voucher("g2", "002", "Journal", DIRECT + NESTED)), DAY)
    v = result["vouchers"][0]
    assert [e["qty"] for e in v["parser_emitted"]] == ["5", "10"]  # parser v1.2 also reads Journal ledger stock
    assert v["ledger_entries"][0]["ledger"].startswith("h:")
    assert "Supplier A" not in str(result)
    kept = audit(register(voucher("g3", "003", "Journal", NESTED)), DAY, names=True)
    assert kept["vouchers"][0]["ledger_entries"][0]["ledger"] == "Supplier A"


def test_other_types_only_selected_by_number_and_census_covers_all():
    xml = register(voucher("g4", "10", "Purchase", DIRECT), voucher("g5", "11", "Journal", ""))
    result = audit(xml, DAY, numbers={"10"})
    assert {v["voucher_number"] for v in result["vouchers"]} == {"10", "11"}
    assert result["selected_without_any_stock_element"] == 1
    assert "Purchase" in result["stock_paths_by_voucher_type"]
