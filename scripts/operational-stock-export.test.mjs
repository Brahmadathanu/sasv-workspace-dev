import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = (path) => readFileSync(new URL("../public/shared/js/" + path, import.meta.url), "utf8");
const stock = read("operational-stock.js").replace(/^import .*;$/m, "").replaceAll("export ", "");
const pec = read("procurement-execution-console.js");
const functionBody = (name) => {
  const result = pec.match(new RegExp("^(?:async )?function " + name + "\\([\\s\\S]*?^}", "m"));
  assert.ok(result, name);
  return result[0];
};

test("indent export uses one stock quantity and the same quality evidence in PDF, CSV and TSV", async () => {
  const stockRows = [
    { stock_item_id: 1, stock_status: "VERIFIED_BOOK_STOCK", stock_qty: 62.5, mos_status: "AVAILABLE", mos_months: 1.3 },
    { stock_item_id: 2, stock_status: "VERIFIED_ZERO_STOCK", stock_qty: 0, mos_status: "AVAILABLE", mos_months: 0 },
    { stock_item_id: 3, stock_status: "WITHHELD_NOT_CERTIFIED", stock_qty: null, mos_status: "AVAILABLE", mos_months: 0 },
    { stock_item_id: 4, stock_status: "NEGATIVE_BOOK_STOCK", stock_qty: -0.455, mos_status: "UNAVAILABLE_NEGATIVE_STOCK", mos_months: null },
  ];
  const reported = [40, 40, 40, 40].map((qty, index) => ({
    inv_stock_item_id: index + 1, qty_on_hand: qty, source_kind: "rm",
  }));
  const context = {
    supabase: {
      async rpc(name, args) {
        assert.equal(name, "inv_operational_stock");
        assert.equal(args.p_module, "procurement-execution-console");
        return { data: { enabled: true, scope: "COMPANY", rows: stockRows } };
      },
      from(table) {
        return { select: () => ({ in: async () => ({ data: table === "v_stock_current_by_item" ? reported : [] }) }) };
      },
    },
    rpcPecIndentLines: async () => [1, 2, 3, 4, 5].map(id => (
      { stock_item_id: id, indent_line_id: id, indent_line_sort_no: id, requested_qty: 8, remaining_qty: 7 }
    )),
    rpcPecSourcingDecisions: async () => [],
    compareNumAsc: (a, b) => a - b,
    canonicalMaterialClassText: () => "",
    itemNames: { ensure: async () => false, text: (id, name) => String(name ?? "") },
  };
  const { rows, pdfLines } = await vm.runInNewContext(
    [stock, functionBody("fmtFixed"), functionBody("buildIndentRequisitionRows"), "buildIndentRequisitionRows(1)"].join("\n"),
    context,
  );
  assert.deepEqual(Array.from(rows, row => row["Qty. in Stock"]), ["62.500", "0.000", "40.000", "-0.455", ""]);
  assert.deepEqual(Array.from(pdfLines, row => row.qtyInStock), Array.from(rows, row => row["Qty. in Stock"]));
  assert.deepEqual(Array.from(pdfLines, row => row.remarks), Array.from(rows, row => row.Remarks));
  assert.deepEqual(Array.from(rows, row => Number(row["Qty. to be Purchased"])), [7, 7, 7, 7, 7]);
  assert.match(rows[0].Remarks, /Verified\. MOS 1\.3/);
  assert.match(rows[1].Remarks, /Verified\. MOS 0$/);
  assert.match(rows[2].Remarks, /Unverified\. MOS unavailable/);
  assert.match(rows[3].Remarks, /Negative stock\. MOS unavailable/);
  assert.match(rows[4].Remarks, /Stock unavailable\. MOS unavailable/);
  assert.doesNotMatch(rows.map(row => row.Remarks).join(" "), /C1|C2|preview|legacy/i);
});
