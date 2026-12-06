// Shadow-only consumer behavior. Callers pass the requested completed reporting months.
export function summarizeCanonicalConsumption(rows, expectedMonths) {
  if (expectedMonths.length === 0 || new Set(expectedMonths).size !== expectedMonths.length) {
    return { quantity: null, status: "INCOMPLETE_HISTORICAL_WINDOW" };
  }
  const expected = new Set(expectedMonths);
  const byMonth = new Map();
  for (const row of rows) {
    if (!expected.has(row.month_start_date)) continue;
    if (byMonth.has(row.month_start_date)) return { quantity: null, status: "DUPLICATE_MONTH" };
    byMonth.set(row.month_start_date, row);
  }
  let quantity = 0;
  for (const month of expected) {
    const row = byMonth.get(month);
    if (!row) return { quantity: null, status: "INCOMPLETE_HISTORICAL_WINDOW" };
    if (!row.month_valid || !["VALID", "VERIFIED_ZERO"].includes(row.month_status)) {
      return { quantity: null, status: row.month_status ?? "INCOMPLETE_EXTRACTION" };
    }
    if (row.total_consumed_qty == null || String(row.total_consumed_qty).trim() === "") {
      return { quantity: null, status: "INCOMPLETE_EXTRACTION" };
    }
    const value = Number(row.total_consumed_qty);
    if (!Number.isFinite(value)) return { quantity: null, status: "INCOMPLETE_EXTRACTION" };
    quantity += value;
  }
  return { quantity, status: quantity === 0 ? "VERIFIED_ZERO" : "VALID" };
}
