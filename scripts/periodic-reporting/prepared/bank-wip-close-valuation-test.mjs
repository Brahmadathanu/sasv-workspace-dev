// Generate a read-only SQL fixture query from the exact prepared function body.
// node scripts/periodic-reporting/prepared/bank-wip-close-valuation-test.mjs > /tmp/bank-wip-fixture.sql
// Execute the generated SELECT in an isolated Postgres session; it performs no DDL or DML.
import { readFileSync } from "node:fs";
const load = name => readFileSync(new URL(name, import.meta.url), "utf8");
const data = JSON.parse(load("./bank-wip-close-valuation-fixtures.json"));
const file = load("./bank-wip-close-valuation-core.sql");
const parts = file.split("$bank_wip_core$");
if (parts.length !== 3) throw new Error("Missing or ambiguous valuation body delimiters");
const body = parts[1].trim().replace(/;$/, "").replaceAll("$1", "c.evidence").replaceAll("$2", "c.selection");
const quote = s => "'" + String(s).replaceAll("'", "''") + "'";
const rows = data.cases.map(c => {
  const evidence = { ...data.base, ...c.changes };
  const selection = Object.hasOwn(c, "selection") ? quote(JSON.stringify(c.selection)) + "::jsonb" : "NULL::jsonb";
  return "(" + [quote(c.id), quote(JSON.stringify(evidence)) + "::jsonb", selection,
    c.expected_total === null ? "NULL::numeric" : quote(c.expected_total) + "::numeric", String(c.expected_valid)].join(",") + ")";
}).join(",\n");
process.stdout.write("WITH cases(id,evidence,selection,expected_total,expected_valid) AS (VALUES\n" + rows +
  "\n), results AS (SELECT c.*,x.result FROM cases c CROSS JOIN LATERAL (\n" + body +
  "\n) x), checks AS (SELECT *, (result->>'selection_valid')::boolean IS NOT DISTINCT FROM expected_valid AND (result->>'bank_total_exact')::numeric IS NOT DISTINCT FROM expected_total AND (result->>'bank_issue_allowed')::boolean IS NOT DISTINCT FROM (expected_total IS NOT NULL) AND ((expected_total IS NULL AND result->'rows'='null'::jsonb AND result->'stage_totals'='null'::jsonb) OR (expected_total IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result->'rows') z(v) WHERE NOT (result->'selected_stages' @> jsonb_build_array(z.v->>'stage'))))) AS passed FROM results) SELECT count(*) AS cases,count(*) FILTER (WHERE passed) AS passed,coalesce(jsonb_agg(jsonb_build_object('id',id,'expected_total',expected_total,'result',result) ORDER BY id) FILTER(WHERE NOT passed),'[]') AS failed FROM checks;\n");
