/**
 * Builds ONE self-contained HTML file of the Documents tab's stability report card and the Stage 2 QC Register together driven by invented fixture data (no server, no network, no production).
 *   node scripts/build-qc-register-fixture-preview.mjs [outfile]      default: dist-preview/qc-register-fixture-preview.html
 * It bundles the unmodified production screen modules (public/shared/js/eaushadhi-*.js) with the contract tests' mock server; nothing is copied or reimplemented.
 */
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.resolve(process.argv[2] || path.join(root, "dist-preview", "qc-register-fixture-preview.html"));
const js = (f) => path.join(root, "public/shared/js", f);
/** The stylesheets exactly as the application loads them: @import resolved recursively, url() fonts and images embedded, so the page needs nothing else. */
const seen0 = new Set();
const MIME = { ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".svg": "image/svg+xml", ".png": "image/png" };
function css(file, seen = new Set()) {
  const abs = path.resolve(path.join(root, "public/shared/css"), file); if (seen.has(abs)) return ""; seen.add(abs);
  let s = fs.readFileSync(abs, "utf8");
  s = s.replace(/@import\s+(?:url\()?["']([^"']+)["']\)?[^;]*;/g, (_m, spec) => css(path.relative(path.join(root, "public/shared/css"), path.resolve(path.dirname(abs), spec)), seen));
  return s.replace(/url\(\s*["']?(?!data:|https?:|#)([^"')]+)["']?\s*\)/g, (m, u) => { const f = path.resolve(path.dirname(abs), u.split(/[?#]/)[0]); return fs.existsSync(f) ? `url("data:${MIME[path.extname(f)] || "application/octet-stream"};base64,${fs.readFileSync(f).toString("base64")}")` : m; });
}
const MODULES = [["eaushadhi-documents", js("eaushadhi-documents.js")], ["eaushadhi-qc-register", js("eaushadhi-qc-register.js")], ["eaushadhi-portal-cards", js("eaushadhi-portal-cards.js")], ["eaushadhi-qc-register-ui", js("eaushadhi-qc-register-ui.js")], ["eaushadhi-documents-ui", js("eaushadhi-documents-ui.js")],
  ["qc-register-fake-server", path.join(root, "scripts/fixtures/qc-register-fake-server.mjs")], ["qc-register-preview-page", path.join(root, "scripts/fixtures/qc-register-preview-page.js")]];
const key = (spec) => path.basename(spec).replace(/\.(m?js)$/, "");
function wrap([name, file]) {
  let src = fs.readFileSync(file, "utf8");
  src = src.replace(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)";?/g, (_m, names, spec) => `const {${names.replace(/\s+as\s+/g, ": ")}} = __m[${JSON.stringify(key(spec))}];`);
  const names = [];
  src = src.replace(/^export\s+(?:async\s+)?(const|function|class)\s+([A-Za-z0-9_$]+)/gm, (m, kind, n) => { names.push(n); return m.replace(/^export\s+/, ""); });
  if (/^export\s/m.test(src) || /^import\s/m.test(src)) throw new Error(`${name}: unsupported import/export form`);
  return `__m[${JSON.stringify(name)}] = (() => {\n${src}\nreturn { ${names.join(", ")} };\n})();`;
}
const bundle = `const __m = {};\n${MODULES.map(wrap).join("\n")}`;
if (/<\/script/i.test(bundle)) throw new Error("bundle contains </script");
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>Documents and QC Register - fixture preview (not production)</title>
<meta name="claude:search" content="A clickable preview of a quality-control study register for pharmaceutical products, filled with invented sample data. Switch between sample Classical and Proprietary products, check or upload sample reports, choose which study is used, and see the paused state shown during a system switch-over. Nothing is saved and nothing leaves the page.">
<style>${["style.css", "sasv-primitives.css", "sasv-module-rail.css", "sasv-eaushadhi-review.css"].map((f) => css(f, seen0)).join("\n")}</style>
<style>
.fx-bar{position:sticky;top:0;z-index:20;background:var(--surface,#fff);border-bottom:1px solid var(--border,#d0d5dd);padding:10px 12px;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:end}
.fx-bar label{display:flex;flex-direction:column;font-size:12px;gap:2px}.fx-bar select,.fx-bar button{font:inherit;padding:4px 6px;max-width:100%}.fx-bar label{min-width:0;max-width:100%}.fx-bar label:first-child{flex:1 1 100%}.fx-bar label:first-child select{width:100%}
.fx-tabs{display:flex;gap:6px;margin:0 0 10px;flex-wrap:wrap}.fx-tabs button{font:inherit;padding:6px 14px;border:1px solid var(--border,#d0d5dd);border-radius:6px;background:var(--surface,#fff);cursor:pointer}.fx-tabs button[aria-selected=true]{background:#1f2937;color:#fff;border-color:#1f2937}
.fx-note{background:#fff7e0;border-bottom:1px solid #e6c34a;color:#4a3a00;padding:8px 12px;font-size:13px}
.fx-toasts{position:fixed;right:12px;bottom:12px;display:flex;flex-direction:column;gap:6px;z-index:30;max-width:min(380px,92vw)}
.fx-toast{padding:8px 12px;border-radius:6px;background:#1f2937;color:#fff;font-size:13px}.fx-error{background:#9b1c1c}.fx-success{background:#166534}
.fx-confirm{position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;z-index:40}.fx-confirm[hidden]{display:none}
.fx-confirm div{background:var(--surface,#fff);padding:18px;border-radius:8px;max-width:340px;width:90%}.fx-confirm .row{display:flex;gap:8px;justify-content:flex-end;margin-top:14px}
</style></head>
<body class="sasv-module sasv-module--app sasv-eaushadhi-review ea-mode-programme" data-theme="system">
<div class="fx-note"><strong>Fixture preview - invented data, not production.</strong> This page cannot reach Supabase, the network or the e-Aushadhi portal. Everything you change is held in this page only and is lost on reload. Try it as the operator would: add the stability report on the Documents tab, then see the same report state on the QC Register. Both tabs run the same screen code as the application.</div>
<div class="fx-bar">
<label>Product<select id="fxProduct"></select></label>
<label>Cutover pause<span><input type="checkbox" id="fxPause"> paused</span></label>
<label>Next file check<select id="fxCheck"><option value="pass">passes</option><option value="fail">fails</option></select></label>
<label>Laboratory list<select id="fxLabs"><option value="ok">loads</option><option value="fail">fails to load</option><option value="empty">empty</option></select></label>
<label>View as<select id="fxRole"><option value="edit">editor</option><option value="read">read-only viewer</option></select></label>
<button id="fxReset" type="button">Reset fixture data</button></div>
<main style="padding:12px">
<h2 id="fxHeading" class="section-title" style="margin:0 0 8px"></h2>
<div class="fx-tabs" role="tablist" aria-label="Product workflow"><button type="button" role="tab" id="fxTabDocs" aria-selected="true" data-testid="tab-documents">Documents</button><button type="button" role="tab" id="fxTabQc" aria-selected="false" data-testid="tab-qc">QC Register</button></div>
<div id="panelDocs" class="tab-panel"><div id="stabilityReportHost" data-testid="stability-host"></div></div>
<div id="tab-qc" class="tab-panel" hidden></div></main>
<div class="fx-toasts" id="fxToasts" aria-live="polite"></div>
<div class="fx-confirm" id="fxConfirm" hidden role="dialog" aria-modal="true"><div><strong>Unsaved study changes</strong><p>You have unsaved changes to this study. Discard them?</p><div class="row"><button id="fxKeep" type="button">Keep editing</button><button id="fxDiscard" type="button">Discard changes</button></div></div></div>
<script>${bundle}</script></body></html>`;
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, html);
console.log(`wrote ${path.relative(root, out)} (${html.length} bytes)`);
