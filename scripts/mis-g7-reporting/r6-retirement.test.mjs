import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
const dir="docs/executive-mis-g7-server/";
test("Final retirement removes both legacy route assets",()=>{for(const path of ["public/shared/sales-viewer.html","public/shared/js/sales-viewer.js"])assert.throws(()=>read(path),{code:"ENOENT"});});
test("R6 destructive candidate exact eight RESTRICT drops, no business table changes",()=>{const sql=read(dir+"R6_RETIREMENT_NOT_A_MIGRATION.sql");assert.equal((sql.match(/^DROP VIEW /gm)||[]).length,6);assert.equal((sql.match(/^DROP FUNCTION /gm)||[]).length,2);assert.equal((sql.match(/ RESTRICT;/g)||[]).length,8);assert.doesNotMatch(sql,/\bCASCADE\b|DROP TABLE|DELETE FROM|TRUNCATE/i);const m=JSON.parse(read(dir+"R6_LIVE_RETIREMENT_MANIFEST.json"));for(const x of [...m.views,...m.functions]){assert.ok(sql.includes(x.hash));assert.ok(sql.includes("public."+x.name));}});
test("R6 navigation candidate leaves all permission assignments and targets untouched",()=>{const sql=read(dir+"R6_NAVIGATION_NOT_A_MIGRATION.sql");assert.doesNotMatch(sql,/DELETE|INSERT|user_permissions_canonical|permission_targets|DROP|is_assignable\s*=/i);assert.match(sql,/nav_enabled=false/);assert.match(sql,/sales-data-viewer/);});
