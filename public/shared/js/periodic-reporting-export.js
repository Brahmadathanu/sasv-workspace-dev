// Periodic Management Reporting — output: portrait share images, A4 PDF, print, downloads.
// Images are drawn from the same report HTML through an SVG <foreignObject> (system and bundled fonts embedded), so what is shared is
// what is on screen. Annexure tables are written as vector text so every row is present and searchable; nothing is truncated.
import { PdfDoc, textWidth, fitText, winAnsi } from "./periodic-reporting-pdf.js?v=20261226-pr34";
import { buildReportPdf } from "./periodic-reporting-report.js?v=20261226-pr34";
import { zipStore } from "./periodic-reporting-wip.js?v=20261226-pr34";
import { fmtDate, fmtInstant, periodLabel, KINDS } from "./periodic-reporting-contract.js?v=20261226-pr34";

const FONT_FILES = [
  ["Inter", 400, "../fonts/inter/latin-400-normal.woff2"], ["Inter", 500, "../fonts/inter/latin-500-normal.woff2"], ["Inter", 600, "../fonts/inter/latin-600-normal.woff2"], ["Inter", 700, "../fonts/inter/latin-700-normal.woff2"],
];
let assets = null;
const b64 = (buf) => { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
export async function loadAssets(base = new URL("./", import.meta.url)) {
  if (assets) return assets;
  const cssUrl = new URL("../periodic-reporting/sasv-periodic-reporting.css?v=20261226-pr34", base);
  let css = await (await fetch(cssUrl)).text();
  css = css.replace(/@font-face\s*\{[^}]*\}/g, "").replace(/@import[^;]+;/g, "");
  const faces = [];
  for (const [fam, wt, rel] of FONT_FILES) {
    try { const r = await fetch(new URL(rel, base)); if (r.ok) faces.push(`@font-face{font-family:"${fam}";font-weight:${wt};font-style:normal;src:url(data:font/woff2;base64,${b64(await r.arrayBuffer())}) format("woff2")}`); } catch { /* falls back to system fonts */ }
  }
  assets = { css: faces.join("\n") + "\n" + css.replace(/]]>/g, "] ]>") };
  return assets;
}

function mountOffscreen(html, width, cls = "") {
  const host = document.createElement("div");
  host.className = `pr-offscreen ${cls}`;
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;pointer-events:none;`;
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}
async function settle(host) {
  if (document.fonts?.ready) await document.fonts.ready;
  await Promise.all([...host.querySelectorAll("img")].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));
}
function svgFor(innerXhtml, w, h, css) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" class="pr-raster-root" style="width:${w}px;height:${h}px;overflow:hidden"><style><![CDATA[${css}]]></style>${innerXhtml}</div></foreignObject></svg>`;
}
export class RasterUnavailable extends Error { constructor(message, cause) { super(message); this.name = "RasterUnavailable"; this.cause = cause; } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => r()) : setTimeout(r, 16)));
// Safari/WebKit can (a) taint a canvas that has drawn an SVG foreignObject, and (b) draw it blank the first time. Both are detected here
// (a getImageData read throws when tainted; a sampled grid must contain non-background pixels) so the caller can retry or fall back.
function looksDrawn(canvas, bg) {
  const s = document.createElement("canvas"); s.width = 48; s.height = 48;
  const c = s.getContext("2d", { willReadFrequently: true });
  c.fillStyle = bg; c.fillRect(0, 0, 48, 48); // an engine that draws nothing must read back as pure background
  c.drawImage(canvas, 0, 0, 48, 48);
  const d = c.getImageData(0, 0, 48, 48).data; // throws SecurityError when tainted
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(bg) || [0, "ff", "ff", "ff"];
  const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i], 16));
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - r) > 10 || Math.abs(d[i + 1] - g) > 10 || Math.abs(d[i + 2] - b) > 10) return true;
  return false;
}
async function drawSvg(svg, w, h, scale, type, quality, bg = "#ffffff", trim = false) {
  const img = new Image();
  img.decoding = "sync";
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new RasterUnavailable("The browser could not draw this report page as an image.")); img.src = url; });
  try { await img.decode?.(); } catch { /* decode() can reject for SVG in some engines; onload already fired */ }
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  const ctx = c.getContext("2d");
  let drawn = false;
  for (let attempt = 0; attempt < 3 && !drawn; attempt++) {
    if (attempt) { await wait(120 * attempt); await nextFrame(); } // WebKit: the first draw of a foreignObject image can be blank
    ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    try { drawn = looksDrawn(c, bg); } catch (e) { throw new RasterUnavailable("This browser does not allow report pages to be turned into image files.", e); }
  }
  if (!drawn) throw new RasterUnavailable("The browser drew an empty image for this report page.");
  let out = c;
  if (trim) { // the page is measured with the live fonts; the drawn image can come out a little shorter. Drop the empty strip below the content.
    try {
      const { data } = ctx.getImageData(0, 0, c.width, c.height), px = c.width * 4;
      let last = c.height - 1;
      const bgRow = (y) => { for (let x = 0; x < c.width; x++) { const i = y * px + x * 4; if (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250) return false; } return true; };
      while (last > 0 && bgRow(last)) last--;
      const keep = Math.min(c.height, last + 1 + Math.round(14 * scale));
      if (keep < c.height - 8) { out = document.createElement("canvas"); out.width = c.width; out.height = keep; const o = out.getContext("2d"); o.fillStyle = bg; o.fillRect(0, 0, out.width, out.height); o.drawImage(c, 0, 0); }
    } catch { /* keep the full image */ }
  }
  const blob = await new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new RasterUnavailable("Image encoding was refused by the browser."))), type, quality));
  return { blob, width: out.width, height: out.height };
}
let probeResult = null;
/** One small known drawing, checked pixel-wise: true when this browser can produce report images reliably. */
export async function rasterWorks() {
  if (probeResult !== null) return probeResult;
  try {
    const { css } = await loadAssets();
    const svg = svgFor('<div style="width:80px;height:40px;background:#14263b;color:#fff;font:700 16px Inter,sans-serif">₹ 12</div>', 80, 40, css);
    await drawSvg(svg, 80, 40, 1, "image/png", 0.9, "#ffffff");
    probeResult = true;
  } catch { probeResult = false; }
  return probeResult;
}

// html: one root element (a .pr-card or an A4 page wrapper). Returns { blob, width, height } in device pixels.
export async function rasterize(html, { width = 540, scale = 2, type = "image/png", quality = 0.92, cls = "" } = {}) {
  const { css } = await loadAssets();
  const host = mountOffscreen(html, width, cls);
  try {
    await settle(host);
    const el = host.firstElementChild;
    const h = Math.ceil(el.getBoundingClientRect().height);
    const xhtml = new XMLSerializer().serializeToString(el);
    return await drawSvg(svgFor(xhtml, width, h, css), width, h, scale, type, quality, "#ffffff", cls === "pr-cardhost");
  } finally { host.remove(); }
}

export async function cardImages(cards, { onProgress, scale = 2 } = {}) {
  const out = [];
  for (let i = 0; i < cards.length; i++) {
    const r = await rasterize(cards[i].html, { width: 540, scale, cls: "pr-cardhost" });
    out.push({ id: cards[i].id, title: cards[i].title, ...r });
    onProgress?.({ done: i + 1, total: cards.length });
  }
  return out;
}

// ---- A4 PDF ---------------------------------------------------------------------------------------------------------------------------
const PX = 794; // A4 width at 96 dpi
// Safe cut points: bottoms of panels/headers where no other panel straddles the line.
function cutPoints(root) {
  const base = root.getBoundingClientRect().top;
  const boxes = [...root.querySelectorAll(".pr-panel, .pr-chh, .pr-mast, .pr-kpis, .pr-tablewrap, .pr-fine, .pd-block, .pr-st-sub, .pd-narr")].map((e) => { const r = e.getBoundingClientRect(); return [r.top - base, r.bottom - base]; });
  const cuts = boxes.map((b) => b[1]).filter((y) => !boxes.some(([t, b]) => t < y - 1 && b > y + 1));
  return [...new Set(cuts.map((y) => Math.round(y)))].sort((a, b) => a - b);
}
export async function executivePages(html, { pageH = 1000, scale = 2 } = {}) {
  const { css } = await loadAssets();
  const host = mountOffscreen(html, PX, "pr-a4host");
  try {
    await settle(host);
    const root = host.firstElementChild;
    const total = Math.ceil(root.getBoundingClientRect().height);
    const cuts = cutPoints(root);
    const forced = [...root.querySelectorAll(".pd-break")].map((e) => Math.round(e.getBoundingClientRect().top - root.getBoundingClientRect().top)); // an explicit page end (after the briefing)
    const xhtml = new XMLSerializer().serializeToString(root);
    const slices = [];
    let y0 = 0;
    while (y0 < total - 2) {
      let y1 = Math.min(y0 + pageH, total);
      const fb = forced.find((f) => f > y0 + 20 && f <= y0 + pageH);
      if (fb) y1 = fb;
      else if (y1 < total) { const ok = cuts.filter((c) => c > y0 + pageH * 0.45 && c <= y0 + pageH); if (ok.length) y1 = ok[ok.length - 1]; }
      slices.push([y0, y1]); y0 = y1;
    }
    const pages = [];
    for (const [a, b] of slices) {
      const h = Math.max(1, Math.round(b - a));
      const inner = `<div style="position:absolute;left:0;top:${-a}px;width:${PX}px">${xhtml}</div>`;
      const svg = svgFor(`<div style="position:relative;width:${PX}px;height:${h}px;overflow:hidden">${inner}</div>`, PX, h, css);
      const r = await drawSvg(svg, PX, h, scale, "image/jpeg", 0.9, "#ffffff");
      pages.push({ ...r, bytes: new Uint8Array(await r.blob.arrayBuffer()), cssH: h });
    }
    return pages;
  } finally { host.remove(); }
}

// The PDF carries the leading rows of each annexure (about one page each) so it stays a readable report; every row stays in the on-screen Annexures view.
// The management PDF is a written, vector A4 report (no images): see periodic-reporting-report.js.
export async function managementPdf({ doc, annexures = [], onStep, exportedAt = null }) { return buildReportPdf({ doc, annexures, onStep, exportedAt }); }

// ---- download / share / print ---------------------------------------------------------------------------------------------------------
export function download(blobOrBytes, filename, type = "application/octet-stream") {
  const blob = blobOrBytes instanceof Blob ? blobOrBytes : new Blob([blobOrBytes], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename; a.rel = "noopener";
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
export async function shareFiles(files, { title, text } = {}) {
  if (!navigator.canShare || !navigator.canShare({ files })) return false;
  try { await navigator.share({ files, title, text }); return true; } catch (e) { if (e?.name === "AbortError") return true; return false; }
}
export const fileStem = (doc) => `SASV-${doc.kind}-${doc.to}`;
export async function zipImages(images, stem) {
  const files = [];
  for (const [i, im] of images.entries()) files.push([`${stem}-${String(i + 1).padStart(2, "0")}-${im.id}.png`, new Uint8Array(await im.blob.arrayBuffer())]);
  return zipStore(files);
}
export function printWith({ title, landscape = false, header = "", wip = false }) {
  const prev = document.title;
  const style = document.createElement("style");
  style.id = "pr-print-page";
  style.textContent = `@page{size:A4 ${landscape ? "landscape" : "portrait"};margin:${landscape ? "14mm 10mm 14mm" : "13mm 11mm 15mm"};@bottom-right{content:"Page " counter(page) " of " counter(pages);font:600 8pt Inter,Arial,sans-serif;color:#14263b}@bottom-left{content:${JSON.stringify(header)};font:7.5pt Inter,Arial,sans-serif;color:#55606e}@top-right{content:${JSON.stringify(wip ? "SASV · Monthly Consolidated WIP Statement" : "SASV · Production")};font:7.5pt Inter,Arial,sans-serif;color:#55606e}}`;
  document.head.appendChild(style);
  document.title = title;
  const done = () => { document.title = prev; style.remove(); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
  setTimeout(done, 60000);
}
export { winAnsi, fitText, fmtDate };
