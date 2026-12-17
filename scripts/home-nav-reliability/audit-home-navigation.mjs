// Static audit: for every page with a HOME control, locate the module that binds it and
// flag bindings that sit behind an earlier `await`, inside DOMContentLoaded, or in a
// dynamically imported module (DOMContentLoaded may already have fired).
// Usage: node scripts/home-nav-reliability/audit-home-navigation.mjs [--json]
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "../..");
const pageDirs = [".", "public/shared", "public/utilities-hub"];
const homeRe = /(homeBtn|kycHome|goHome|bindHomeNavigation|home-nav-early)/;
const bindRe = /(homeBtn|elHome|kycHome|\bhb\b|fp-access-home)[^\n]*(onclick|addEventListener)|goHome\(\)|bindHomeNavigation\(/;
const rows = [];
function entryScripts(htmlPath) {
  const html = fs.readFileSync(htmlPath, "utf8");
  const out = [];
  for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) out.push(path.resolve(path.dirname(htmlPath), m[1]));
  return out.filter((p) => p.endsWith(".js") && fs.existsSync(p) && !p.includes("/vendor/"));
}
function expand(file, seen = new Set(), dyn = false) {
  if (seen.has(file)) return [];
  seen.add(file);
  const src = fs.readFileSync(file, "utf8");
  const res = [{ file, src, dyn }];
  for (const m of src.matchAll(/import\(\s*["'](\.[^"']+)["']\s*\)/g)) {
    const p = path.resolve(path.dirname(file), m[1]);
    if (fs.existsSync(p)) res.push(...expand(p, seen, true));
  }
  return res;
}
for (const d of pageDirs) {
  const dir = path.join(root, d);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".html"))) {
    const htmlPath = path.join(dir, f);
    const html = fs.readFileSync(htmlPath, "utf8");
    if (!/id="(homeBtn|kycHome)"/.test(html)) continue;
    const early = /sasv-home-nav-early\.js/.test(html);
    const mods = entryScripts(htmlPath).flatMap((s) => expand(s));
    const findings = [];
    let bound = false;
    for (const { file, src, dyn } of mods) {
      const lines = src.split("\n");
      lines.forEach((ln, i) => {
        if (!bindRe.test(ln) || /^\s*(\/\/|\*)/.test(ln)) return;
        if (!homeRe.test(ln) && !/goHome/.test(ln)) return;
        bound = true;
        const ind = ln.match(/^\s*/)[0].length;
        let awaits = 0, ctx = "top-level";
        for (let j = i - 1; j >= 0; j--) {
          const l = lines[j]; if (!l.trim()) continue;
          const li = l.match(/^\s*/)[0].length;
          if (li < ind && /[{(]\s*$/.test(l)) { ctx = l.trim().slice(0, 60); break; }
          if (li === ind && /\bawait\b/.test(l) && !/^\s*\/\//.test(l)) awaits++;
        }
        const dcl = /DOMContentLoaded/.test(ctx) || /DOMContentLoaded/.test(src);
        findings.push({ module: path.relative(root, file), line: i + 1, awaitsBefore: awaits, enclosing: ctx, dynamicImport: dyn, domContentLoaded: dcl });
      });
    }
    const risky = findings.some((x) => x.awaitsBefore > 0 || (x.dynamicImport && x.domContentLoaded));
    rows.push({ page: path.relative(root, htmlPath), bound, earlyBinder: early, risky: risky || !bound, findings });
  }
}
if (process.argv.includes("--json")) console.log(JSON.stringify(rows, null, 1));
else for (const r of rows) {
  const tag = r.earlyBinder ? "EARLY-OK" : r.risky ? "AT-RISK " : "ok      ";
  console.log(tag, r.page, r.findings.map((x) => `${path.basename(x.module)}:${x.line}[aw${x.awaitsBefore}${x.dynamicImport ? ",dyn" : ""}${x.domContentLoaded ? ",dcl" : ""}]`).join(" ") || (r.bound ? "" : "no binding found"));
}
