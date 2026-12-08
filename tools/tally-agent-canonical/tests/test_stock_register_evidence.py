from scripts.stock_register_evidence import corroborate_day


def test_register_qty_disagreement_preserves_both_unmatched_rows():
    entry = {"date": "2026-06-08", "party": "Supplier", "voucher_type": "Journal",
             "voucher_number": "001", "inward": 20, "inward_value": 60,
             "outward": None, "outward_value": None, "closing": 20}
    scoped = {"organization": "SASV", "item": "Material", "scope_label": "Godown : Store",
              "period_label": "For 8-Jun-26", "entries": [entry]}
    longer = {**scoped, "entries": [{**entry, "inward": 21}]}

    result = corroborate_day(scoped, longer)

    assert result["matched_rows"] == 0
    assert result["day_only_rows"] == result["longer_only_rows"] == 1
    assert result["scope"] == "Store"
    assert result["reported_closing"] == 20
