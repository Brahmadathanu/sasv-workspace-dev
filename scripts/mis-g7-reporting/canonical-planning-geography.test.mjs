import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const forecast = readFileSync(new URL("../../public/shared/js/forecast-console.js", import.meta.url), "utf8");
const workbench = readFileSync(new URL("../../js/production-planning-workbench.js", import.meta.url), "utf8");
test("planning clients have no legacy geography dependency", () => {
  for (const source of [forecast, workbench]) assert.doesNotMatch(source, /v_sdv_dim_godown_region/);
});
test("canonical geography queries preserve existing response fields", () => {
  for (const source of [forecast, workbench]) {
    assert.match(source, /\.from\("regions"\)\s*\.select\("region_id:id,region_code:code"\)\s*\.in\("id",/);
    assert.match(source, /\.from\("godowns"\)\s*\.select\("godown_id:id,godown_code:code"\)\s*\.in\("id",/);
  }
  assert.equal([...forecast.matchAll(/\.from\("regions"\)\s*\.select\("region_id:id"\)\s*\.ilike\("code",/g)].length, 2);
  assert.equal([...forecast.matchAll(/\.from\("godowns"\)\s*\.select\("godown_id:id"\)[\s\S]*?\.ilike\("code",/g)].length, 3);
});
test("override filters load both canonical masters and retain selection IDs", () => {
  assert.match(forecast, /supabase\.from\("regions"\)\.select\("id,code"\)/);
  assert.match(forecast, /supabase\.from\("godowns"\)\.select\("id,code,region_id"\)/);
  assert.match(forecast, /regionMap\.set\(Number\(r\.id\), String\(r\.code\)\)/);
  assert.match(forecast, /godownMap\.set\(Number\(g\.id\), String\(g\.code\)\)/);
});
