import pytest
from scripts.inv_movement_parse import (parse_movement_lines, parse_qty, InvMovementParseError)

D = "2026-04-01"

def voucher(guid, vtype, items, number="1", mode="Use for Stock Journal", narr="", date="20260401",
            extra="", alter="10"):
    inv = ""
    for tag, name, qty, dp, godown, dest in items:
        ba = f"<BATCHALLOCATIONS.LIST><GODOWNNAME>{godown}</GODOWNNAME><DESTINATIONGODOWNNAME>{dest}</DESTINATIONGODOWNNAME></BATCHALLOCATIONS.LIST>" if godown is not None else ""
        inv += (f"<{tag}><STOCKITEMNAME>{name}</STOCKITEMNAME><ISDEEMEDPOSITIVE>{dp}</ISDEEMEDPOSITIVE>"
                f"<ACTUALQTY>{qty}</ACTUALQTY><BILLEDQTY>{qty}</BILLEDQTY><AMOUNT>10.00</AMOUNT>{ba}</{tag}>")
    return (f'<VOUCHER REMOTEID="r-{guid}" VCHTYPE="{vtype}"><DATE>{date}</DATE><GUID>{guid}</GUID>'
            f"<ALTERID>{alter}</ALTERID><VOUCHERTYPENAME>{vtype}</VOUCHERTYPENAME><VOUCHERNUMBER>{number}</VOUCHERNUMBER>"
            f"<VCHENTRYMODE>{mode}</VCHENTRYMODE><NARRATION>{narr}</NARRATION>{extra}{inv}</VOUCHER>")

def doc(*vs):
    return ("<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><TALLYMESSAGE>"
            + "".join(vs) + "</TALLYMESSAGE></DATA></BODY></ENVELOPE>").encode()

FW = "Warehouse No.2 (Ready to Use)"

def april_first():
    qs = [750, 750, 700, 700, 500, 700, 700, 800]
    vs = [voucher(f"g{i}", "Firewood - Issue",
                  [("INVENTORYENTRIESIN.LIST", "", "", "", None, None),
                   ("INVENTORYENTRIESOUT.LIST", "Fire Wood", f"{q}.000 Kg. = {q*1000} Gm.", "No", FW, FW)],
                  number=str(i + 1), narr="firewood used for boiler")
          for i, q in enumerate(qs)]
    vs.append(voucher("gx", "Stock Journal : RMS",
                      [("INVENTORYENTRIESIN.LIST", "Fire Wood", "5587.000 Kg. = 5587000 Gm.", "Yes", FW, "")],
                      narr="Excess stock"))
    return doc(*vs)

def test_known_firewood_case_separates_issue_from_excess_stock():
    lines, st = parse_movement_lines(april_first(), D)
    issues = [l for l in lines if l["voucher_type"] == "Firewood - Issue"]
    adj = [l for l in lines if l["voucher_type"] == "Stock Journal : RMS"]
    assert len(issues) == 8 and len(adj) == 1
    assert sum(float(l["qty_orig"]) for l in issues) == 5600.0
    assert all(l["direction"] == "OUT" and l["uom_orig"] == "Kg." for l in issues)
    assert adj[0]["direction"] == "IN" and float(adj[0]["qty_orig"]) == 5587.0
    assert adj[0]["narration"] == "Excess stock"
    assert st["vouchers_seen"] == 9 and st["lines"] == 9 and st["vouchers_with_inventory"] == 9

def test_alt_uom_and_original_text_preserved():
    l = parse_movement_lines(april_first(), D)[0][0]
    assert l["qty_raw"].startswith("750.000 Kg.") and l["alt_uom"] == "Gm." and float(l["alt_qty"]) == 750000.0

def test_line_identity_unique_and_stable():
    a, _ = parse_movement_lines(april_first(), D)
    b, _ = parse_movement_lines(april_first(), D)
    assert [x["line_key"] for x in a] == [x["line_key"] for x in b]
    assert len({x["line_key"] for x in a}) == len(a)
    assert [x["line_hash"] for x in a] == [x["line_hash"] for x in b]

def test_empty_placeholder_entries_skipped():
    lines, _ = parse_movement_lines(april_first(), D)
    assert all(l["tally_item_name"] for l in lines)

@pytest.mark.parametrize("txt,qty,uom,status", [
    ("750.000 Kg. =  750000 Gm.", "750.000", "Kg.", "OK"),
    ("430 Nos", "430", "Nos", "OK"),
    ("1,234.50 Ltr", "1234.50", "Ltr", "OK"),
    ("1 Kg 500 Gm", "1", "Kg", "COMPOUND_UNIT"),
    ("", None, None, "EMPTY"),
    ("abc", None, None, "UNPARSEABLE"),
])
def test_parse_qty(txt, qty, uom, status):
    q = parse_qty(txt)
    assert q["qty_status"] == status and q["uom"] == uom
    assert (None if q["qty"] is None else format(q["qty"], "f")) == qty

def test_cancelled_deleted_optional_counted_not_emitted():
    items = [("INVENTORYENTRIESOUT.LIST", "Fire Wood", "10 Kg.", "No", FW, FW)]
    xml = doc(voucher("a", "Firewood - Issue", items, extra="<ISCANCELLED>Yes</ISCANCELLED>"),
              voucher("b", "Firewood - Issue", items, extra="<ISDELETED>Yes</ISDELETED>"),
              voucher("c", "Firewood - Issue", items, extra="<ISOPTIONAL>Yes</ISOPTIONAL>"),
              voucher("d", "Firewood - Issue", items))
    lines, st = parse_movement_lines(xml, D)
    assert len(lines) == 1 and lines[0]["voucher_guid"] == "d"
    assert (st["vouchers_cancelled"], st["vouchers_deleted"], st["vouchers_optional"]) == (1, 1, 1)

def test_wrong_date_fails_closed():
    with pytest.raises(InvMovementParseError, match="expected"):
        parse_movement_lines(doc(voucher("a", "X", [], date="20260331")), D)

def test_duplicate_and_missing_guid_fail_closed():
    items = [("INVENTORYENTRIESOUT.LIST", "Fire Wood", "10 Kg.", "No", FW, FW)]
    with pytest.raises(InvMovementParseError, match="duplicate"):
        parse_movement_lines(doc(voucher("a", "X", items), voucher("a", "X", items)), D)
    bad = doc(voucher("", "X", items).replace("<GUID></GUID>", ""))
    with pytest.raises(InvMovementParseError, match="GUID"):
        parse_movement_lines(bad, D)

def test_unparseable_quantity_fails_closed():
    with pytest.raises(InvMovementParseError, match="unparseable"):
        parse_movement_lines(doc(voucher("a", "X", [("INVENTORYENTRIESOUT.LIST", "Fire Wood", "n/a", "No", FW, FW)])), D)

def test_direction_conflict_flagged_explicit_tag_wins():
    lines, st = parse_movement_lines(doc(voucher("a", "X", [("INVENTORYENTRIESOUT.LIST", "Fire Wood", "10 Kg.", "Yes", FW, FW)])), D)
    assert lines[0]["direction"] == "OUT" and "DIRECTION_CONFLICT" in lines[0]["parse_flags"] and st["direction_conflicts"] == 1

def test_generic_tag_uses_deemed_positive():
    lines, _ = parse_movement_lines(doc(voucher("a", "Credit Purchase", [("ALLINVENTORYENTRIES.LIST", "Fire Wood", "10 Kg.", "Yes", FW, FW),
                                                                       ("ALLINVENTORYENTRIES.LIST", "Varali", "5 Kg.", "No", FW, FW)])), D)
    assert [l["direction"] for l in lines] == ["IN", "OUT"]

def test_multi_allocation_creates_one_line_per_godown_with_flag_when_qty_missing():
    inv = ("<INVENTORYENTRIESOUT.LIST><STOCKITEMNAME>Fire Wood</STOCKITEMNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>"
           "<ACTUALQTY>10 Kg.</ACTUALQTY><BATCHALLOCATIONS.LIST><GODOWNNAME>G1</GODOWNNAME></BATCHALLOCATIONS.LIST>"
           "<BATCHALLOCATIONS.LIST><GODOWNNAME>G2</GODOWNNAME></BATCHALLOCATIONS.LIST></INVENTORYENTRIESOUT.LIST>")
    x = doc(f'<VOUCHER><DATE>20260401</DATE><GUID>m1</GUID><VOUCHERTYPENAME>X</VOUCHERTYPENAME>{inv}</VOUCHER>')
    lines, _ = parse_movement_lines(x, D)
    assert len(lines) == 2 and all("ALLOC_QTY_MISSING" in l["parse_flags"] for l in lines)
    assert [l["line_key"] for l in lines] == ["m1#1.0", "m1#1.1"]

def test_zero_voucher_day_is_empty_not_error():
    lines, st = parse_movement_lines(doc(), D)
    assert lines == [] and st["vouchers_seen"] == 0 and len(st["source_hash"]) == 64


def _journal(vtype):
    led = ("<ALLLEDGERENTRIES.LIST><LEDGERNAME>Wood Expense</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>"
           "<INVENTORYALLOCATIONS.LIST><STOCKITEMNAME>Fire Wood</STOCKITEMNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>"
           "<ACTUALQTY>19510.000 Kg. =  19510000</ACTUALQTY><AMOUNT>-136570.00</AMOUNT>"
           "<BATCHALLOCATIONS.LIST><GODOWNNAME>Main</GODOWNNAME></BATCHALLOCATIONS.LIST></INVENTORYALLOCATIONS.LIST>"
           "</ALLLEDGERENTRIES.LIST>")
    return voucher("j1", vtype, [], number="001", mode="Accounting Invoice", extra=led)


def test_journal_ledger_allocation_stock_is_read():
    lines, st = parse_movement_lines(doc(_journal("Journal")), D)
    assert len(lines) == 1 and st["vouchers_with_inventory"] == 1
    r = lines[0]
    assert (r["tally_item_name"], r["direction"], r["qty_orig"], r["uom_orig"], r["godown"]) == \
        ("Fire Wood", "IN", "19510.000", "Kg.", "Main")
    assert r["voucher_shape"] == "IN_ONLY" and "LEDGER_ALLOCATION_STOCK" in r["parse_flags"]
    assert r["line_hash"]


def test_ledger_allocation_stock_not_read_for_other_voucher_types():
    lines, st = parse_movement_lines(doc(_journal("Credit Purchase")), D)
    assert lines == [] and st["vouchers_with_inventory"] == 0


# --- structural completeness (independent of business classification) -----------------------------
def test_structure_journal_supported_has_no_exception():
    _, st = parse_movement_lines(doc(_journal("Journal")), D)
    s = st["structure"]
    assert s["inventory_bearing_vouchers"] == 1 and s["supported_allocations"] == 1
    assert s["unsupported_allocations"] == 0 and s["exceptions"] == []


def test_structure_nested_stock_in_other_voucher_type_is_unsupported_and_scoped():
    lines, st = parse_movement_lines(doc(_journal("Credit Purchase")), D)
    s = st["structure"]
    assert lines == [] and s["unsupported_allocations"] == 1 and s["unsupported_vouchers"] == 1
    e = s["exceptions"][0]
    assert (e["voucher_type"], e["voucher_number"], e["voucher_guid"], e["allocations"]) == ("Credit Purchase", "001", "j1", 1)
    assert e["ancestry"] == "ALLLEDGERENTRIES.LIST/INVENTORYALLOCATIONS.LIST"


def test_structure_exception_does_not_invalidate_other_vouchers_of_the_day():
    lines, st = parse_movement_lines(doc(_journal("Credit Purchase"), voucher(
        "ok", "Firewood - Issue", [("INVENTORYENTRIESOUT.LIST", "Fire Wood", "10.000 Kg.", "No", FW, FW)], number="9")), D)
    assert len(lines) == 1 and st["structure"]["supported_allocations"] == 1
    assert st["structure"]["unsupported_allocations"] == 1


def test_structure_accounting_only_voucher_is_not_inventory_bearing():
    v = voucher("a1", "Journal", [], number="5", mode="Accounting Invoice",
                extra="<ALLLEDGERENTRIES.LIST><LEDGERNAME>Cash</LEDGERNAME><AMOUNT>10</AMOUNT></ALLLEDGERENTRIES.LIST>")
    lines, st = parse_movement_lines(doc(v), D)
    s = st["structure"]
    assert lines == [] and s["inventory_bearing_vouchers"] == 0 and s["unsupported_allocations"] == 0


def test_structure_nested_duplicate_representation_is_counted_not_read_twice():
    extra = ""
    inner = ("<ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>Fire Wood</STOCKITEMNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>"
             "<ACTUALQTY>5.000 Kg.</ACTUALQTY><AMOUNT>1</AMOUNT>"
             "<INVENTORYALLOCATIONS.LIST><STOCKITEMNAME>Fire Wood</STOCKITEMNAME></INVENTORYALLOCATIONS.LIST>"
             "</ALLINVENTORYENTRIES.LIST>")
    v = voucher("d1", "Purchase", [], number="7", extra=inner)
    lines, st = parse_movement_lines(doc(v), D)
    s = st["structure"]
    assert len(lines) == 1 and s["supported_allocations"] == 1
    assert s["duplicate_representations"] == 1 and s["unsupported_allocations"] == 0


def test_structure_unknown_voucher_type_with_standard_inventory_is_supported():
    v = voucher("u1", "Brand New Type", [("ALLINVENTORYENTRIES.LIST", "Fire Wood", "3.000 Kg.", "Yes", FW, "")], number="2")
    lines, st = parse_movement_lines(doc(v), D)
    assert len(lines) == 1 and st["structure"]["unsupported_allocations"] == 0 and lines[0]["voucher_type"] == "Brand New Type"


def test_structure_rerun_is_idempotent_for_hashes():
    a, _ = parse_movement_lines(doc(_journal("Journal")), D)
    b, _ = parse_movement_lines(doc(_journal("Journal")), D)
    assert [x["line_hash"] for x in a] == [x["line_hash"] for x in b] and len({x["line_key"] for x in a}) == len(a)
