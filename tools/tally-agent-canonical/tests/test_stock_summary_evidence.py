from openpyxl import Workbook

from scripts.stock_summary_evidence import compare_boundaries, read_summary


def test_preserves_blank_base_units_and_reports_quantity_exceptions(tmp_path):
    path = tmp_path / "stock-summary.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.title = "Stock Summary"
    sheet["A1"] = "SASV"
    sheet["A6"] = sheet["B8"] = "1-Apr-24 to 31-Mar-26"
    sheet["B7"] = "SASV 2025-2026"
    for column in (2, 5, 8, 11):
        sheet.cell(10, column, "Quantity")
    sheet["A11"] = "Carton"
    sheet["F11"] = 5
    sheet["I11"] = 3
    sheet["L11"] = 2
    sheet["A12"] = "Second material"
    sheet["C12"] = 4.5
    sheet["A13"] = "Grand Total"
    book.save(path)

    report = read_summary(path)
    carton, second = report["records"]
    assert report["displayed_period"] == "1-Apr-24 to 31-Mar-26"
    assert carton["opening"] is carton["base_uom"] is None
    assert carton["balance_delta"] == "0"
    assert second["balance_delta"] == "4.5"

    following = {**report, "records": [{**carton, "opening": 2},
                                       {**second, "opening": 4.5}]}
    statuses = {item["name"]: item["status"] for item in compare_boundaries(report, following)}
    assert statuses == {"Carton": "exact_quantity_match", "Second material": "quantity_difference"}


def test_master_binds_same_fiscal_opening_without_filling_missing_names(tmp_path):
    from scripts.stock_summary_evidence import attach_master

    path = tmp_path / "master.xlsx"
    book = Workbook()
    sheet = book.active
    sheet["A1"] = "SASV"
    sheet["A6"] = "1-Apr-25 to 31-Mar-26"
    for column, value in enumerate(("Sl. No.", "Name of Item", "Under", "Units", "Opening Qty"), 1):
        sheet.cell(7, column, value)
    sheet.append([1, "Carton", "PM", "Nos", 7])
    book.save(path)
    report = {"organization": "SASV", "company": "SASV 2025-2026",
              "displayed_period": "1-Apr-24 to 31-Mar-26",
              "records": [{"name": "Carton", "opening": 7}, {"name": "Similar Carton", "opening": 7}]}

    attach_master(report, path)

    matched, unresolved = report["records"]
    assert (matched["base_uom"], matched["master_row"], matched["master_status"]) == ("Nos", 8, "OPENING_MATCH")
    assert unresolved["master_status"] == "MISSING_OR_AMBIGUOUS_NAME"
    assert report["master"]["opening_as_of"] == "2025-04-01"
